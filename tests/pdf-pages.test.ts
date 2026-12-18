import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { exportPdf, type Built } from "../src/app/pipeline";
import { auditBook } from "../src/engine/a11y";
import { loadBook, type VaultSource } from "../src/engine/book";
import { layoutBook } from "../src/engine/layout";
import type { FontSet } from "../src/engine/fonts";
import { testFonts } from "./helpers/fonts";
import { memVault } from "./helpers/memVault";

// The reader and the embedder are Book Studio Pro's; here a stand-in built on pdf-lib shows the free
// engine's plumbing: a PDF in the text becomes whole pages of the book, one per PDF page.
vi.mock("../src/engine/pdf-pages", () => ({
  PDF_PAGES_INCLUDED: true,
  readPdfPages: async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getSize()),
  embedPdfPage: async (doc: PDFDocument, bytes: Uint8Array, index: number) => (await doc.embedPdf(bytes, [index]))[0],
}));

let fonts: FontSet;
beforeAll(async () => {
  fonts = await testFonts();
});

async function build(vault: VaultSource, pdfPages: boolean): Promise<Built> {
  const book = await loadBook(vault, "Book.md", {}, { pdfPages });
  return { book, layout: layoutBook(book, fonts, { hyphenator: null }), audit: auditBook(book, { pageList: true }), ms: 0 };
}

async function samplePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]).drawText(`Annex page ${i + 1}`, { x: 72, y: 700 });
  return doc.save();
}

const MANIFEST = "---\nbook: true\ntitle: Annex Book\nauthor: Ada Writer\n---\n## Chapters\n1. [[One]]\n";

describe("PDF pages in the book (stand-in for Pro)", () => {
  it("print each page of the PDF on a page of its own, after the text before it", async () => {
    const vault = memVault({ "Book.md": MANIFEST, "One.md": "# One\n\nBefore the annex.\n\n![[Annex.pdf]]\n\nAfter the annex.\n", "Annex.pdf": await samplePdf(3) });
    const noPdf = await build(vault, false);
    const withPdf = await build(vault, true);
    const marks = (b: typeof withPdf) => b.layout.pages.map((p) => p.draws.find((d) => d.kind === "image" && d.pdfPage !== undefined)).filter(Boolean);
    expect(marks(noPdf)).toHaveLength(0);
    const pages = marks(withPdf);
    expect(pages.map((d) => d?.kind === "image" && d.pdfPage)).toEqual([0, 1, 2]);
    // The three PDF pages follow one another, each alone on its page of the book.
    const at = withPdf.layout.pages.flatMap((p, i) => (p.draws.some((d) => d.kind === "image" && d.pdfPage !== undefined) ? [i] : []));
    expect(at[2] - at[0]).toBe(2);
    const bytes = await exportPdf(withPdf, fonts);
    const out = await PDFDocument.load(bytes.data);
    expect(out.getPageCount()).toBe(withPdf.layout.pages.length);
  });

  it("keeps the box for every other output and when the build prints no PDF pages", async () => {
    const vault = memVault({ "Book.md": MANIFEST, "One.md": "# One\n\n![[Annex.pdf]]\n", "Annex.pdf": await samplePdf(2) });
    const free = await loadBook(vault, "Book.md");
    const b = free.chapters[0].blocks[0];
    expect(b.kind === "blockquote" && b.pdf).toBeFalsy();
    const pro = await loadBook(vault, "Book.md", {}, { pdfPages: true });
    const c = pro.chapters[0].blocks[0];
    expect(c.kind === "blockquote" && c.pdf?.pages.length).toBe(2);
    expect(pro.pdfs?.has("Annex.pdf")).toBe(true);
  });
});
