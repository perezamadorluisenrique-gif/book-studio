// Build a book and its outputs. Shared by both hosts and the sample script;
// the plan decides what the outputs include, never what can be previewed.

import { FREE_EDITION, PRODUCT_NAME, VERSION } from "../config";
import { auditBook, type AuditResult } from "../engine/a11y";
import { accessibilityReport } from "../engine/a11y-report";
import { loadBook, type VaultSource } from "../engine/book";
import type { DiagramRenderer } from "../engine/diagrams";
import { editionBinding, planEditions, type Edition } from "../engine/editions";
import { runPreflight } from "../engine/preflight";
import { preflightReport } from "../engine/preflight-report";
import { epubBlockers, hasFeature, printBlockers, type ExportBlocker, type Plan } from "../engine/entitlements";
import { bookSlug, writeEpub } from "../engine/epub";
import type { FontSet } from "../engine/fonts";
import { loadHyphenator } from "../engine/hyphenate";
import { layoutBook, type Layout, type LayoutCache } from "../engine/layout/index";
import type { Book, BookSettings } from "../engine/model";
import { composeCover, type Cover, type CoverOptions } from "../engine/cover/cover";
import { writePdf } from "../engine/pdf";

export const GENERATOR = `${PRODUCT_NAME} ${VERSION}`;

export interface Built {
  book: Book;
  layout: Layout;
  audit: AuditResult;
  ms: number;
}

/**
 * `cache` carries what earlier builds of the same book learned, so a rebuild after an edit only sets what changed.
 * `layout` sets the pages elsewhere (a web worker); when it fails, they are set here.
 */
export async function buildBook(source: VaultSource, manifestPath: string, fonts: FontSet, overrides: Partial<BookSettings> = {}, opts: { cache?: LayoutCache; layout?: (book: Book) => Promise<Layout>; diagrams?: DiagramRenderer } = {}): Promise<Built> {
  const t0 = performance.now();
  // Box sets always load so free users can preview them; exporting one needs Pro.
  const book = await loadBook(source, manifestPath, overrides, { boxSets: !FREE_EDITION, pdfPages: !FREE_EDITION, diagrams: opts.diagrams });
  const away = opts.layout ? await opts.layout(book).catch(() => null) : null;
  const layout = away ?? layoutBook(book, fonts, { hyphenator: book.settings.hyphenate ? await loadHyphenator(book.meta.language) : null, cache: opts.cache });
  const audit = auditBook(book, { pageList: true });
  return { book, layout, audit, ms: Math.round(performance.now() - t0) };
}

export { spineWidth } from "../engine/cover/geometry";

export const isBoxSet = (book: Book) => book.chapters.some((c) => c.volume);

export function pdfBlockers(plan: Plan, built: Built): ExportBlocker[] {
  return printBlockers(plan, built.book.settings, { boxSet: isBoxSet(built.book), index: built.book.meta.indexTerms.length > 0 });
}

export function ebookBlockers(plan: Plan, built: Built): ExportBlocker[] {
  return epubBlockers(plan, built.book.settings, { boxSet: isBoxSet(built.book) });
}

export const SAMPLE_WATERMARK = "SAMPLE – Book Studio Pro";

/** `sample` stamps every page with a watermark, so a Pro design can be tried in KDP's previewer but not printed. */
export async function exportPdf(built: Built, fonts: FontSet, opts: { sample?: boolean } = {}): Promise<{ name: string; data: Uint8Array }> {
  const data = await writePdf(built.book, built.layout, fonts, { producer: GENERATOR, watermark: opts.sample ? SAMPLE_WATERMARK : undefined });
  return { name: `${bookSlug(built.book)}-paperback-${built.layout.trim.id}${opts.sample ? "-SAMPLE" : ""}.pdf`, data };
}

/** The flat paperback cover for the book as laid out, sized to its page count and paper. */
export function buildCover(built: Built, fonts: FontSet, opts: CoverOptions = {}): Cover {
  return composeCover(built.book, fonts, built.layout.pages.length, opts);
}

export async function exportCover(built: Built, fonts: FontSet, opts: CoverOptions = {}): Promise<{ name: string; data: Uint8Array; cover: Cover }> {
  const cover = buildCover(built, fonts, opts);
  const data = await writePdf(built.book, cover.layout, fonts, { producer: GENERATOR, title: `${built.book.meta.title}: cover` });
  return { name: `${bookSlug(built.book)}-cover-${built.layout.trim.id}-${built.layout.pages.length}p.pdf`, data, cover };
}

export interface EpubChoices {
  /** Declare conformance when the audit passes (Pro). */
  claim: boolean;
  certifiedBy?: string;
}

export async function exportEpub(built: Built, fonts: FontSet, plan: Plan, choices: EpubChoices): Promise<{ name: string; data: Uint8Array }> {
  const pack = hasFeature(plan, "accessiblePack");
  // The page list names print pages, so it only goes in when that print edition can be made.
  const printable = pdfBlockers(plan, built).length === 0;
  const data = await writeEpub(built.book, {
    accessiblePack: pack,
    layout: printable ? built.layout : undefined,
    // Print page numbers are only claimed when the page list is really written (pack and a printable edition).
    audit: pack && printable ? built.audit : auditBook(built.book, { pageList: false }),
    claimConformance: pack && choices.claim,
    certifiedBy: choices.certifiedBy || undefined,
    fonts,
    generator: GENERATOR,
  });
  return { name: `${bookSlug(built.book)}.epub`, data };
}

export function exportReport(built: Built, plan: Plan, choices: EpubChoices): { name: string; data: string } {
  const pageList = pdfBlockers(plan, built).length === 0;
  const claimed = choices.claim && built.audit.passed;
  const certifiedBy = choices.certifiedBy || built.book.meta.publisher || built.book.meta.authors.join(", ") || undefined;
  const data = accessibilityReport(built.book, built.audit, { claimed, certifiedBy: claimed ? certifiedBy : undefined, pageList, generator: GENERATOR });
  return { name: `${bookSlug(built.book)}-accessibility-report.html`, data };
}

export interface EditionFile {
  name: string;
  mime: string;
  data: Uint8Array | string;
  /** On the preflight report: what KDP would refuse in this edition. */
  errors?: string[];
}

/**
 * Everything one edition produces, named with the edition's id: the print PDF
 * with its cover and preflight report, or the EPUB. Editions are built one after
 * another, never in parallel, so a phone isn't asked to hold several books at once.
 */
export async function exportEdition(source: VaultSource, manifestPath: string, fonts: FontSet, edition: Edition, plan: Plan, choices: EpubChoices, diagrams?: DiagramRenderer): Promise<EditionFile[]> {
  const built = await buildBookEdition(source, manifestPath, fonts, edition, diagrams);
  const prefix = `${edition.id}-`;
  const out: EditionFile[] = [];
  if (edition.format === "epub") {
    const epub = await exportEpub(built, fonts, plan, choices);
    out.push({ name: prefix + epub.name, mime: "application/epub+zip", data: epub.data });
    return out;
  }
  // A hardcover has its own page range and case cover; the interior PDF is named after it too.
  const binding = editionBinding(edition, built.layout.pages.length) ?? undefined;
  const pdf = await exportPdf(built, fonts);
  out.push({ name: prefix + (binding ? pdf.name.replace("-paperback-", `-${binding.name}-`) : pdf.name), mime: "application/pdf", data: pdf.data });
  const cover = await exportCover(built, fonts, { geometry: binding?.cover });
  out.push({ name: prefix + cover.name, mime: "application/pdf", data: cover.data });
  const report = await runPreflight({ book: built.book, layout: built.layout, fonts, pdf: pdf.data, binding });
  out.push({ name: `${prefix}${bookSlug(built.book)}-kdp-preflight.html`, mime: "text/html", data: preflightReport(built.book, report, { generator: GENERATOR }), errors: report.findings.filter((f) => f.severity === "error").map((f) => f.message) });
  return out;
}

export async function buildBookEdition(source: VaultSource, manifestPath: string, fonts: FontSet, edition: Edition, diagrams?: DiagramRenderer): Promise<Built> {
  const t0 = performance.now();
  const book = await loadBook(source, manifestPath, edition.settings, { boxSets: !FREE_EDITION, pdfPages: !FREE_EDITION, meta: { isbnPrint: edition.format === "print" ? edition.isbn : undefined, isbnEbook: edition.format === "epub" ? edition.isbn : undefined, edition: edition.edition }, diagrams });
  const layout = layoutBook(book, fonts, { hyphenator: book.settings.hyphenate ? await loadHyphenator(book.meta.language) : null });
  return { book, layout, audit: auditBook(book, { pageList: true }), ms: Math.round(performance.now() - t0) };
}

export { planEditions };
