// Load a book: read the manifest, parse every listed note, number chapters,
// gather footnotes and images. Hosts supply file access through VaultSource.

import type { Block, Book, BookMeta, BookSettings, BookWarning, Chapter, ImageAsset, ImageRef, Inline, Note, SectionType } from "./model";
import { inlineText } from "./model";
import { fmGet, fmList, fmString, isManifestFrontmatter, parseManifest, type Manifest, type ManifestEntry } from "./manifest";
import { readManifest, samePath } from "./longform";
import { parseMarkdown, parseNoteText, splitFrontmatter, type NoteDef, type ParseContext, type ParsedNote } from "./markdown";
import { loadTranslation } from "./bilingual";
import { imageInfo } from "./images";
import { applyCitations, loadLibrary } from "./book-citations";
import { parseCoverDesign } from "./cover/design";
import { smartenText } from "./typography";
import { stripPartPrefix } from "./i18n";
import { renderDiagrams, warnUndrawnDiagrams, type DiagramRenderer } from "./diagrams";
import { readPdfPages } from "./pdf-pages";
import { DEFAULT_TRIM, trimById } from "./trims";

export interface VaultSource {
  read(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  /** Resolve a link target written in note `from` to a vault path. */
  resolve(target: string, from: string): string | null;
  /** Every file path, when the host can tell. */
  list?(): string[];
}

const SECTION_TYPES: [RegExp, SectionType][] = [
  [/^(prologue|pr[oó]logo|prolog)$/i, "prologue"],
  [/^(epilogue|ep[ií]logo|epilog)$/i, "epilogue"],
  [/^(foreword|vorwort|pr[ée]face de)/i, "foreword"],
  [/^(preface|prefacio|pr[ée]face)$/i, "preface"],
  [/^(introduction|introducci[oó]n|einleitung)$/i, "introduction"],
  [/^(acknowledge?ments|agradecimientos|danksagung|remerciements)$/i, "acknowledgments"],
  [/^(afterword|nachwort|postfacio)$/i, "afterword"],
  [/^(appendix|ap[eé]ndice|anhang|annexe)\b/i, "appendix"],
  [/^(glossary|glosario|glossar)$/i, "glossary"],
  [/^(bibliography|references|works cited|bibliograf[ií]a|referencias( bibliogr[aá]ficas)?|obras citadas|literatur(verzeichnis)?|bibliographie|références|riferimenti bibliografici|referências)$/i, "bibliography"],
  [/^colophon$/i, "colophon"],
];

const SECTION_NAMES = new Set<string>(["chapter", "part", "prologue", "epilogue", "foreword", "preface", "introduction", "acknowledgments", "afterword", "appendix", "glossary", "bibliography", "colophon", "other"]);

function sectionTypeFor(title: string): SectionType | null {
  const t = title.trim();
  for (const [re, type] of SECTION_TYPES) if (re.test(t)) return type;
  return null;
}

function basename(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

/** "03 - The Storm" → "The Storm"; "Chapter 3" stays. */
export function titleFromFilename(path: string): string {
  const b = basename(path).replace(/^\d+[\s._-]+(?=\S)/, "");
  return b || basename(path);
}

function collectImages(blocks: Block[], out: ImageRef[]): void {
  for (const b of blocks) {
    if (b.kind === "image") out.push(b.image);
    else if (b.kind === "blockquote") collectImages(b.blocks, out);
    else if (b.kind === "list") b.items.forEach((it) => collectImages(it, out));
  }
}

function walkInlines(blocks: Block[], fn: (inlines: Inline[]) => Inline[]): void {
  for (const b of blocks) {
    if (b.kind === "paragraph" || b.kind === "heading") b.inlines = fn(b.inlines);
    else if (b.kind === "blockquote") walkInlines(b.blocks, fn);
    else if (b.kind === "list") b.items.forEach((it) => walkInlines(it, fn));
    else if (b.kind === "table") {
      b.header = b.header.map(fn);
      b.rows = b.rows.map((r) => r.map(fn));
    }
  }
}

function editionsOf(v: unknown): Record<string, Record<string, unknown>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, Record<string, unknown>> = {};
  for (const [id, body] of Object.entries(v as Record<string, unknown>)) if (body && typeof body === "object" && !Array.isArray(body)) out[id] = body as Record<string, unknown>;
  return out;
}

export interface LoadOptions {
  /** Metadata an edition changes: its own ISBN and edition line. */
  meta?: Partial<Pick<BookMeta, "isbnPrint" | "isbnEbook" | "edition">>;
  /** Read notes that are book manifests themselves as box-set volumes (Pro). */
  boxSets?: boolean;
  /** Draws ```mermaid blocks; without one they print as code. */
  diagrams?: DiagramRenderer;
  /** Print the pages of embedded PDFs in the book (Pro). */
  pdfPages?: boolean;
  /** Read the translation the book names, for a bilingual edition (Pro). On unless false. */
  translation?: boolean;
  /** Write the citations and the reference list. On unless false (then `[@key]` stays as it is typed). */
  citations?: boolean;
}

/** The copyright line printed when the book gives none, in the book's language (Spanish or English). */
export function defaultCopyright(language: string, year: string, authors: string[]): string {
  const es = /^es(\b|-|_)/i.test(language);
  const who = authors.join(es ? " y " : " and ") || (es ? "el autor" : "the author");
  return es ? `Copyright © ${year} ${who}. Todos los derechos reservados.` : `Copyright © ${year} ${who}. All rights reserved.`;
}

export async function loadBook(source: VaultSource, manifestPath: string, overrides: Partial<BookSettings> = {}, opts: LoadOptions = {}): Promise<Book> {
  const { manifest, longform, warnings: longformWarnings } = await readManifest(source, manifestPath);
  const fm = manifest.frontmatter;
  const settings: BookSettings = { ...manifest.settings, ...stripUndefined(overrides) };
  const warnings: BookWarning[] = longformWarnings.map((message) => ({ message, src: { file: manifestPath, line: 1 } }));
  const language = fmString(fm, "language", "lang") ?? "en";
  const smart = (s: string | undefined) => (s && settings.smartTypography ? smartenText(s, language) : s);

  const authors = fmList(fm, "author", "authors");
  const year = fmString(fm, "year", "date")?.slice(0, 4) ?? String(new Date().getFullYear());
  const meta: BookMeta = {
    title: smart(fmString(fm, "title")) ?? basename(manifestPath),
    subtitle: smart(fmString(fm, "subtitle")),
    authors,
    language,
    publisher: fmString(fm, "publisher", "imprint"),
    isbnPrint: fmString(fm, "isbn", "isbn-print", "paperback-isbn", "print-isbn"),
    isbnEbook: fmString(fm, "ebook-isbn", "isbn-ebook", "epub-isbn"),
    description: smart(fmString(fm, "description", "blurb")),
    copyright: smart(fmString(fm, "copyright")) ?? defaultCopyright(language, year, authors),
    edition: fmString(fm, "edition"),
    year,
    dedication: smart(fmString(fm, "dedication")),
    epigraph: smart(fmString(fm, "epigraph")),
    epigraphSource: smart(fmString(fm, "epigraph-source", "epigraph-author")),
    alsoBy: fmList(fm, "also-by").map((s) => smart(s) ?? s),
    subjects: fmList(fm, "subjects", "keywords", "genre"),
    series: fmString(fm, "series"),
    seriesNumber: Number(fmString(fm, "series-number", "series-index")) || undefined,
    accessibilitySummary: fmString(fm, "accessibility-summary"),
    editions: editionsOf(fmGet(fm, "editions")),
    indexTerms: fmList(fm, "index-terms").map((t) => t.trim()).filter(Boolean),
    coverDesign: { blurb: [], bio: [] },
  };
  if (!authors.length) warnings.push({ message: "No author in the manifest frontmatter (author: Your Name).", src: { file: manifestPath, line: 1 } });

  const coverTarget = fmGet(fm, "cover", "cover-image");
  if (typeof coverTarget === "string" && coverTarget.trim()) {
    const target = coverTarget.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim();
    const path = source.resolve(target, manifestPath) ?? "";
    if (!path) warnings.push({ message: `Cover image not found: ${target}`, src: { file: manifestPath, line: 1 } });
    meta.cover = { path, target, alt: `Cover of ${meta.title}`, decorative: false };
  }

  const design = meta.coverDesign;
  design.tagline = smart(fmString(fm, "tagline", "cover-tagline"));
  design.spineTitle = fmString(fm, "spine-title", "spine-text");
  design.background = hexColor(fmString(fm, "cover-background", "cover-color"));
  design.ink = hexColor(fmString(fm, "cover-ink", "cover-text-color"));
  design.blurb = (await paragraphsOf(source, manifestPath, fmGet(fm, "back-blurb", "back-cover", "back-cover-text") ?? fmGet(fm, "description", "blurb"))).map((p) => smart(p) ?? p);
  design.bio = (await paragraphsOf(source, manifestPath, fmGet(fm, "author-bio", "about-the-author-short"))).map((p) => smart(p) ?? p);
  const photoTarget = fmGet(fm, "author-photo");
  if (typeof photoTarget === "string" && photoTarget.trim()) {
    const target = photoTarget.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim();
    const path = source.resolve(target, manifestPath) ?? "";
    if (!path) warnings.push({ message: `Author photo not found: ${target}`, src: { file: manifestPath, line: 1 } });
    design.photo = { path, target, alt: `Photo of ${authors[0] ?? "the author"}`, decorative: false };
  }

  const layoutTarget = fmGet(fm, "cover-design", "cover-layout");
  const layoutImages: ImageRef[] = [];
  if (typeof layoutTarget === "string" && layoutTarget.trim()) {
    const target = layoutTarget.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim();
    const path = source.resolve(target, manifestPath);
    if (!path) warnings.push({ message: `Cover design not found: ${target}`, src: { file: manifestPath, line: 1 } });
    else {
      try {
        const parsed = parseCoverDesign(JSON.parse(await source.read(path)));
        for (const problem of parsed.problems) warnings.push({ message: `${target}: ${problem}`, src: { file: path, line: 1 } });
        const resolveImage = (t: string, alt: string): string => {
          const found = source.resolve(t, manifestPath) ?? "";
          if (!found) warnings.push({ message: `Cover design picture not found: ${t}`, src: { file: path, line: 1 } });
          else layoutImages.push({ path: found, target: t, alt, decorative: false });
          return found;
        };
        if (parsed.design.background.kind === "image") parsed.design.background.path = resolveImage(parsed.design.background.target, parsed.design.background.alt);
        for (const l of parsed.design.layers) if (l.kind === "image") l.path = resolveImage(l.target, l.alt);
        meta.coverLayout = parsed.design;
      } catch {
        warnings.push({ message: `The cover design ${target} is not valid JSON, so the typeset cover is used.`, src: { file: path, line: 1 } });
      }
    }
  }

  // Notes the book depends on besides its chapters' own: embedded ones, and a Longform project and its scenes.
  const embeds = new Set<string>(longform ? [longform] : []);
  // A project's scene is the note at that exact path, never another note that happens to have its name.
  const find = (target: string, from: string, exact?: boolean): string | null => {
    const path = source.resolve(target, from);
    return path && (!exact || samePath(path) === samePath(target)) ? path : null;
  };
  const library = opts.citations === false ? null : await loadLibrary(source, manifestPath, fm, language, warnings, embeds);
  let blockCounter = 0;
  const pdfs = new Map<string, Uint8Array>();
  const ctxFor = (file: string): ParseContext => ({
    file,
    lang: language,
    smart: settings.smartTypography,
    nextId: () => `b${++blockCounter}`,
    resolve: (t, from) => source.resolve(t, from),
    readNote: (p) => {
      embeds.add(p);
      return source.read(p);
    },
    warnings,
    cites: library?.found,
    pdfInsert: opts.pdfPages
      ? async (path) => {
          const bytes = await source.readBinary(path);
          const pages = await readPdfPages(bytes);
          if (!pages?.length) return null;
          pdfs.set(path, bytes);
          return { path, pages };
        }
      : undefined,
  });

  const chapters: Chapter[] = [];
  let chapterNumber = 0;
  let partNumber = 0;
  let volumeNumber = 0;

  const addPart = (title: string, line: number, file: string, volume = false, subtitle?: string) => {
    chapters.push({
      id: `ch${chapters.length + 1}`,
      matter: "body",
      type: "part",
      title: [{ kind: "text", text: title, style: {} }],
      titleText: title,
      subtitle,
      partNumber: volume ? ++volumeNumber : ++partNumber,
      volume: volume || undefined,
      blocks: [],
      notes: [],
      src: { file, line },
    });
  };

  // `inVolume` is the manifest of the box-set volume being read: its chapters
  // all go in the body, its own parts are dropped, and numbering restarts.
  const addEntries = async (entries: Manifest["entries"], from: string, inVolume: boolean): Promise<void> => {
    for (const entry of entries) {
      if (entry.kind === "part") {
        if (inVolume) continue;
        const written = stripPartPrefix(entry.title);
        addPart(smart(written) ?? written, entry.line, from);
        continue;
      }
      const path = find(entry.target, from, entry.exact);
      if (!path) {
        warnings.push({ message: `Chapter note not found: ${entry.target}`, src: { file: from, line: entry.line } });
        continue;
      }
      // A PDF listed as a chapter has no text to read: it becomes a chapter that holds the boxed file name.
      const isPdf = /\.pdf$/i.test(path);
      const pdfName = (path.split("/").pop() ?? path).replace(/\.pdf$/i, "");
      const text = isPdf ? `---\ntitle: ${JSON.stringify(pdfName)}\n---\n![[${path.split("/").pop()}]]\n` : await source.read(path);
      const sub = splitFrontmatter(text).frontmatter;
      if (isManifestFrontmatter(sub)) {
        if (inVolume || !opts.boxSets) {
          warnings.push({
            message: inVolume ? `A box-set volume can't contain another book: ${entry.target}` : `${entry.target} is a book of its own. Box sets are part of Book Studio Pro; it was left out.`,
            src: { file: from, line: entry.line },
          });
          continue;
        }
        const volume = parseManifest(text);
        const t = entry.title ?? fmString(volume.frontmatter, "title") ?? titleFromFilename(path);
        addPart(smart(t) ?? t, entry.line, from, true, smart(fmString(volume.frontmatter, "subtitle")));
        const outer = chapterNumber;
        chapterNumber = 0;
        await addEntries(volume.entries, path, true);
        chapterNumber = outer;
        continue;
      }
      await addChapter(entry, path, text, inVolume);
    }
  };

  const addChapter = async (entry: ManifestEntry, path: string, text: string, inVolume: boolean): Promise<void> => {
    const ctx = ctxFor(path);
    const parsed = await parseMarkdown(text, ctx);
    let blocks = parsed.blocks;
    let title: Inline[] | undefined;
    const first = blocks[0];
    if (first?.kind === "heading" && first.level === 1 && !(entry.splitHeadings && blocks.filter((b) => b.kind === "heading" && b.level === 1).length > 1)) {
      title = first.inlines;
      blocks = blocks.slice(1);
    }
    let sceneNumber = 0;
    for (const target of entry.scenes ?? []) {
      const scene = find(target, path, true);
      if (!scene) {
        warnings.push({ message: `Scene note not found: ${target}`, src: { file: path, line: 1 } });
        continue;
      }
      embeds.add(scene);
      const part = await parseMarkdown(await source.read(scene), ctxFor(scene));
      // Two scenes may both use [^1]: give each scene's footnotes names of their own.
      const prefix = `scene${++sceneNumber}-`;
      for (const [id, def] of part.noteDefs) parsed.noteDefs.set(prefix + id, { ...def, file: def.file ?? scene });
      walkInlines(part.blocks, (inlines) => inlines.map((i) => (i.kind === "noteRef" && part.noteDefs.has(i.noteId) ? { ...i, noteId: prefix + i.noteId } : i)));
      if (blocks.length && part.blocks.length) blocks = [...blocks, { kind: "sceneBreak", id: ctx.nextId(), src: { file: scene, line: 1 } }];
      blocks = [...blocks, ...part.blocks];
    }
    if (entry.onlyWithText && !blocks.length) return;

    // A Longform project of one note: each level-1 heading is a chapter, when there are several.
    const cuts = entry.splitHeadings ? blocks.flatMap((b, i) => (b.kind === "heading" && b.level === 1 ? [i] : [])) : [];
    if (cuts.length < 2) return pushChapter(entry, path, parsed, ctx, title, blocks, inVolume);
    if (cuts[0] > 0) await pushChapter(entry, path, parsed, ctx, undefined, blocks.slice(0, cuts[0]), inVolume);
    for (const [n, at] of cuts.entries()) {
      const heading = blocks[at] as Extract<Block, { kind: "heading" }>;
      await pushChapter(entry, path, parsed, ctx, heading.inlines, blocks.slice(at + 1, cuts[n + 1]), inVolume);
    }
  };

  const pushChapter = async (entry: ManifestEntry, path: string, parsed: ParsedNote, ctx: ParseContext, heading: Inline[] | undefined, blocks: Block[], inVolume: boolean): Promise<void> => {
    let title = heading;
    if (entry.title) title = [{ kind: "text", text: smart(entry.title) ?? entry.title, style: {} }];
    if (!title) {
      const t = fmString(parsed.frontmatter, "title") ?? titleFromFilename(path);
      title = [{ kind: "text", text: smart(t) ?? t, style: {} }];
    }
    if (title.some((i) => i.kind === "noteRef")) {
      warnings.push({ message: "A footnote on a chapter title can't be printed; move its [^…] marker into the text.", src: { file: path, line: 1 } });
      title = title.filter((i) => i.kind !== "noteRef");
    }
    const titleText = inlineText(title).trim();
    // A `section:` value that is not a known type (such as "dedication" from the Starter Book) is ignored, not trusted.
    const asked = fmString(parsed.frontmatter, "section", "epub-type")?.trim().toLowerCase();
    const explicitType = SECTION_NAMES.has(asked ?? "") ? (asked as SectionType) : undefined;
    const type: SectionType = explicitType ?? sectionTypeFor(titleText) ?? (entry.matter === "body" ? "chapter" : "other");
    const numberedFm = fmGet(parsed.frontmatter, "numbered");
    const numbered = entry.matter === "body" && type === "chapter" && !entry.unnumbered && numberedFm !== false && numberedFm !== "false";
    const chapter: Chapter = {
      id: `ch${chapters.length + 1}`,
      matter: inVolume ? "body" : entry.matter,
      type,
      title,
      titleText,
      subtitle: smart(fmString(parsed.frontmatter, "subtitle")),
      number: numbered ? ++chapterNumber : undefined,
      blocks,
      notes: [],
      file: path,
      src: { file: path, line: 1 },
    };
    const openerTarget = fmGet(parsed.frontmatter, "chapter-image", "opener-image");
    if (typeof openerTarget === "string" && openerTarget.trim()) {
      const target = openerTarget.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim();
      const found = source.resolve(target, path) ?? "";
      if (!found) warnings.push({ message: `Chapter image not found: ${target}`, src: { file: path, line: 1 } });
      const alt = (fmString(parsed.frontmatter, "chapter-image-alt", "opener-image-alt") ?? "").trim();
      const decorative = /^(decorative|-)$/i.test(alt);
      chapter.openerImage = { path: found, target, alt: decorative ? "" : alt, decorative };
    }
    await attachNotes(chapter, parsed.noteDefs, ctx, settings.footnotes === "page");
    chapters.push(chapter);
  };

  await addEntries(manifest.entries, manifestPath, false);
  if (!chapters.some((c) => c.type !== "part")) {
    warnings.push({ message: "The manifest lists no chapters. Add links like 1. [[Chapter One]] under a ## Chapters heading.", src: { file: manifestPath, line: 1 } });
  }

  if (library) applyCitations(chapters, library, { language, smart: settings.smartTypography, nextId: () => `b${++blockCounter}`, warnings });

  const images = new Map<string, ImageAsset>();
  if (opts.diagrams) await renderDiagrams(chapters, opts.diagrams, { maxPrintInches: (trimById(settings.trim) ?? trimById(DEFAULT_TRIM))?.width ?? 6 }, images, warnings);
  else warnUndrawnDiagrams(chapters, warnings);

  const refs: ImageRef[] = [];
  for (const c of chapters) {
    collectImages(c.blocks, refs);
    if (c.openerImage) refs.push(c.openerImage);
    c.notes.forEach((n) => collectImages(n.blocks, refs));
  }
  if (meta.cover) refs.push(meta.cover);
  if (design.photo) refs.push(design.photo);
  refs.push(...layoutImages);
  for (const ref of refs) {
    if (!ref.path || images.has(ref.path)) continue;
    try {
      const bytes = await source.readBinary(ref.path);
      const info = imageInfo(ref.path, bytes);
      if (info) images.set(ref.path, info);
      else warnings.push({ message: `Only PNG and JPEG images can be printed: ${ref.target}` });
    } catch {
      warnings.push({ message: `Could not read image ${ref.target}` });
    }
  }

  const book: Book = { meta: { ...meta, ...stripUndefined(opts.meta ?? {}) }, chapters, images, ...(pdfs.size ? { pdfs } : {}), ...(/^(true|yes|on|1)$/i.test(fmString(fm, "pdf-links") ?? "") ? { pdfLinks: true } : {}), settings, manifestPath, embeds, warnings };
  if (opts.translation !== false) {
    const translation = await loadTranslation(source, book, fm, opts, loadBook);
    if (translation) book.translation = translation;
  }
  return book;
}

/** `once`: a note called again keeps its number but is not printed a second time. */
async function attachNotes(chapter: Chapter, defs: Map<string, NoteDef>, ctx: ParseContext, once: boolean): Promise<void> {
  const order: string[] = [];
  walkInlines(chapter.blocks, (inlines) => {
    for (const i of inlines) if (i.kind === "noteRef" && !order.includes(i.noteId)) order.push(i.noteId);
    return inlines;
  });
  const renamed = new Map<string, string>();
  const notes: Note[] = [];
  for (const raw of order) {
    const def = defs.get(raw);
    if (!def) {
      ctx.warnings.push({ message: `Footnote [^${raw}] has no definition.`, src: chapter.src });
      continue;
    }
    const number = notes.length + 1;
    const id = `${chapter.id}-n${number}`;
    renamed.set(raw, id);
    // A note from an embedded note resolves its links and images from that note.
    const file = def.file ?? ctx.file;
    notes.push({ id, number, blocks: await parseNoteText(def.text, { ...ctx, file }, def.line), src: { file, line: def.line } });
  }
  const called = new Set<string>();
  walkInlines(chapter.blocks, (inlines) =>
    inlines.flatMap<Inline>((i) => {
      if (i.kind !== "noteRef") return [i];
      const id = renamed.get(i.noteId);
      if (!id) return [];
      const again = once && called.has(id);
      called.add(id);
      return [{ ...i, noteId: id, ...(again ? { again } : {}) }];
    }),
  );
  chapter.notes = notes;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

/** "#abc" or "#aabbcc" in lower case, or undefined for anything else. */
export function hexColor(v: string | undefined): string | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((v ?? "").trim());
  if (!m) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/**
 * Paragraphs of plain text from a frontmatter value: a list of paragraphs, a
 * string with blank lines between them, or a link to a note whose text is used.
 */
async function paragraphsOf(source: VaultSource, from: string, v: unknown): Promise<string[]> {
  let text = "";
  if (Array.isArray(v)) text = v.map((x) => String(x)).join("\n\n");
  else if (typeof v === "string") text = v;
  else return [];
  const link = /^\s*!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/.exec(text);
  if (link) {
    const path = source.resolve(link[1].trim(), from);
    if (!path) return [];
    text = splitFrontmatter(await source.read(path)).body;
  }
  return text
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .replace(/^#+\s+.*$/gm, "")
        .replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__|\*|_|~~|`)/g, "")
        .replace(/^>\s?/gm, "")
        .replace(/\s*\n\s*/g, " ")
        .trim(),
    )
    .filter(Boolean);
}
