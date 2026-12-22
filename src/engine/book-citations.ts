// The citations of a book: reads the files named by `bibliography:`, writes each citation in the text
// once the whole book is read, and adds the list of references. The styles live in `citations/`.

import type { VaultSource } from "./book";
import { CITATION_STYLES, parseBibtex, parseCslJson, processCitations, type CitationStyle, type CiteGroup, type CiteLang, type Library, type Reference, type Run } from "./citations";
import { strings } from "./i18n";
import { fmGet, fmString } from "./manifest";
import { CITE_CLOSE, CITE_OPEN, type FoundCitation } from "./markdown";
import { inlineText, type Block, type BookWarning, type Chapter, type Inline, type InlineStyle } from "./model";
import { glueText, smartenText, type QuoteState } from "./typography";

/** Problems of one bibliography file that are listed one by one. */
const MAX_PROBLEMS = 5;
const MARK = new RegExp(`${CITE_OPEN}(\\d+)${CITE_CLOSE}`);
/** “p. 33” stays on one line. */
const PAGE_LABEL = /(\bpp?\.) (?=[\dA-Za-z])/g;
const MARKS = new RegExp(MARK.source, "g");

export interface BookLibrary {
  library: Library;
  style: CitationStyle;
  lang: CiteLang;
  nocite: string[];
  /** Filled while the notes are read. */
  found: FoundCitation[];
  /** The files, as the book names them, for messages. */
  names: string;
  manifestPath: string;
}

/** Every text in a value: `[[refs.bib]]` without quotes is a list inside a list to YAML. */
function texts(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(texts);
  return typeof v === "string" || typeof v === "number" ? [String(v).trim()].filter(Boolean) : [];
}

/** Tells two works with the same key apart. */
const work = (r: Reference) => `${r.title.replace(/<[^>]*>|[^\p{L}\p{N}]/gu, "").toLowerCase()}|${r.issued?.year ?? ""}`;

/** The style a text names (“APA 7” and “ISO 690” count), or undefined. */
export function citationStyleOf(text: string | undefined): CitationStyle | undefined {
  const s = text?.toLowerCase().replace(/[\s_-]/g, "");
  return CITATION_STYLES.find((x) => x === (s === "apa7" ? "apa" : s === "iso" ? "iso690" : s));
}

/** The files named by `bibliography:` (a name, a list, or names separated by commas), without the brackets of a wikilink. */
export function bibliographyTargets(fm: Record<string, unknown>): string[] {
  return texts(fmGet(fm, "bibliography"))
    .flatMap((t) => t.replace(/(\.(?:bib|bibtex|biblatex|json)(?:\]\])?)\s*[,;]\s*/gi, "$1\n").split("\n"))
    .map((t) => t.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim()).filter(Boolean);
}

const isJson = (path: string, text: string) => /\.json$/i.test(path) || (!/\.(bib|bibtex|biblatex)$/i.test(path) && /^\s*[[{]/.test(text));

/** Reads the bibliography of a book; null when it has none that can be read, so `[@key]` stays as written. */
export async function loadLibrary(source: VaultSource, manifestPath: string, fm: Record<string, unknown>, language: string, warnings: BookWarning[], watch: Set<string>): Promise<BookLibrary | null> {
  const targets = bibliographyTargets(fm);
  if (!targets.length) return null;
  const src = { file: manifestPath, line: 1 };
  const library: Library = { refs: new Map(), problems: [] };
  const read: string[] = [];
  for (const target of targets) {
    const path = source.resolve(target, manifestPath);
    if (!path) {
      warnings.push({ message: `Bibliography file not found: ${target}`, src });
      continue;
    }
    // Watched even when it can't be read, so mending the file rebuilds the preview.
    watch.add(path);
    let text: string;
    try {
      text = (await source.read(path)).replace(/^\uFEFF/, "");
    } catch {
      warnings.push({ message: `Could not read the bibliography file ${target}`, src });
      continue;
    }
    const one = isJson(path, text) ? parseCslJson(text) : parseBibtex(text);
    const clashes: string[] = [];
    for (const [key, ref] of one.refs) {
      const first = library.refs.get(key);
      if (!first) library.refs.set(key, ref);
      else if (work(first) !== work(ref)) clashes.push(key);
    }
    if (clashes.length) warnings.push({ message: `${target}: ${clashes.slice(0, MAX_PROBLEMS).join(", ")}${clashes.length > MAX_PROBLEMS ? "…" : ""} already names another work in ${read.join(", ")}, and that one is used. Give each work its own key.`, src: { file: path, line: 1 } });
    for (const p of one.problems.slice(0, MAX_PROBLEMS)) warnings.push({ message: `${target}: ${p.message}`, src: { file: path, line: p.line ?? 1 } });
    if (one.problems.length > MAX_PROBLEMS) warnings.push({ message: `${target}: ${one.problems.length - MAX_PROBLEMS} more entries have problems.`, src: { file: path, line: 1 } });
    if (!one.refs.size && !one.problems.length) warnings.push({ message: `${target} has no references.`, src: { file: path, line: 1 } });
    read.push(target);
  }
  if (!read.length) return null;

  const asked = fmString(fm, "citation-style");
  const style = citationStyleOf(asked);
  if (asked && !style) warnings.push({ message: `Citation style “${asked}” is not one of apa, iso690 or vancouver, so apa is used.`, src });
  const base = language.toLowerCase().split(/[-_]/)[0];
  if (base !== "en" && base !== "es") warnings.push({ message: "Citations and references are written with English words (“and”, “n.d.”): only English and Spanish are available.", src });
  const nocite = texts(fmGet(fm, "nocite")).flatMap((t) => t.split(/[\s,;]+/)).map((t) => t.replace(/^@/, "")).filter(Boolean);
  return { library, style: style ?? "apa", lang: base === "es" ? "es" : "en", nocite, found: [], names: read.join(", "), manifestPath };
}

interface ApplyOptions {
  language: string;
  smart: boolean;
  nextId: () => string;
  warnings: BookWarning[];
}

/** Calls `inl` with every run of text of some blocks and `str` with every plain string, in reading order. */
function visit(blocks: Block[], inl: (inlines: Inline[]) => Inline[], str: (s: string) => string): void {
  for (const b of blocks) {
    if (b.kind === "paragraph" || b.kind === "heading") b.inlines = inl(b.inlines);
    else if (b.kind === "blockquote") visit(b.blocks, inl, str);
    else if (b.kind === "list") b.items.forEach((it) => visit(it, inl, str));
    else if (b.kind === "table") {
      b.header = b.header.map(inl);
      b.rows = b.rows.map((r) => r.map(inl));
    } else if (b.kind === "image") {
      b.image.alt = str(b.image.alt);
      if (b.image.caption) b.image.caption = str(b.image.caption);
    }
  }
}

/** Writes the citations of the book in its text and adds the references. */
export function applyCitations(chapters: Chapter[], book: BookLibrary, opts: ApplyOptions): void {
  const { found, lang } = book;
  // Code and addresses keep what the author typed.
  const raw = (s: string) => s.replace(MARKS, (m, n: string) => found[Number(n)]?.group.raw ?? m);
  const restore = (blocks: Block[]) => {
    for (const b of blocks) {
      if (b.kind === "code") b.text = raw(b.text);
      else if (b.kind === "blockquote") restore(b.blocks);
      else if (b.kind === "list") b.items.forEach(restore);
      else if (b.kind === "image") b.image.target = raw(b.image.target);
    }
  };

  // First pass: which citations are printed, in reading order. A note counts where it is called.
  const order = new Map<number, number>();
  const groups: CiteGroup[] = [];
  const where: Chapter[] = [];
  for (const ch of chapters) {
    const notes = new Map(ch.notes.map((n) => [n.id, n]));
    const see = (s: string): string => {
      for (const m of s.matchAll(MARKS)) {
        const n = Number(m[1]);
        if (!found[n] || order.has(n)) continue;
        order.set(n, groups.length);
        groups.push(found[n].group);
        where.push(ch);
      }
      return s;
    };
    const seeInlines = (inlines: Inline[]): Inline[] => {
      for (const i of inlines) {
        if (i.kind === "text" && !i.style.code) see(i.text);
        const note = i.kind === "noteRef" ? notes.get(i.noteId) : undefined;
        if (note) {
          notes.delete(note.id);
          visit(note.blocks, seeInlines, see);
        }
      }
      return inlines;
    };
    seeInlines(ch.title);
    visit(ch.blocks, seeInlines, see);
  }

  const done = processCitations(groups, book.library, { style: book.style, lang, nocite: book.nocite });
  // Ids come from the keys, so a new reference doesn't change (and re-typeset) the chapters that cite others.
  const refIds = new Map<string, string>();
  const taken = new Set<string>();
  for (const { key } of done.entries) {
    const stem = `ref-${key.replace(/[^A-Za-z0-9_-]+/g, "-")}`;
    let id = stem;
    for (let n = 2; taken.has(id); n++) id = `${stem}.${n}`;
    taken.add(id);
    refIds.set(key, id);
  }

  const reported = new Set<string>();
  const written = [...order.keys()];
  for (const { group, key } of done.missing) {
    const ch = where[group];
    const id = `${ch?.id ?? ""}|${key}`;
    if (reported.has(id)) continue;
    reported.add(id);
    if (!ch) opts.warnings.push({ message: `nocite: there is no reference “${key}” in ${book.names}.`, src: { file: book.manifestPath, line: 1 } });
    else {
      const hint = groups[group].narrative ? ` If it is not a citation, write \\@${key}.` : "";
      opts.warnings.push({ message: `Chapter “${raw(ch.titleText)}” cites @${key}, which is not in ${book.names}.${hint}`, src: found[written[group]].src });
    }
  }

  /** Printed runs in the style of the text around them; `links` false gives plain words. */
  const styled = (runs: Run[], base: InlineStyle, links: boolean, prev = ""): Inline[] => {
    const state: QuoteState = { stack: [] };
    let last = prev;
    return runs.map((r) => {
      const style: InlineStyle = { ...base };
      if (r.italic) style.italic = !base.italic;
      if (r.sup) style.sup = true;
      if (r.sub) style.sub = true;
      if (links && !base.href) {
        const ref = r.key === undefined ? undefined : refIds.get(r.key);
        if (ref) style.ref = ref;
        else if (r.href) style.href = r.href;
      }
      const text = opts.smart && !r.href ? glueText(smartenText(r.text, opts.language, last, state), opts.language) : r.text;
      last = text.slice(-1) || last;
      return { kind: "text", text: r.href ? text : text.replace(PAGE_LABEL, "$1\u00a0"), style };
    });
  };
  const write = (links: boolean) => (inlines: Inline[]): Inline[] =>
    inlines.flatMap<Inline>((i) => {
      if (i.kind !== "text" || (!i.text.includes(CITE_OPEN) && !i.style.href?.includes("%EE%83%A2") && !i.style.href?.includes(CITE_OPEN))) return [i];
      const base = i.style.href ? { ...i.style, href: raw(i.style.href.replace(/%EE%83%A2/gi, CITE_OPEN).replace(/%EE%83%A3/gi, CITE_CLOSE)) } : i.style;
      if (base.code) return [{ ...i, text: raw(i.text), style: base }];
      return i.text.split(MARK).flatMap<Inline>((part, k) => {
        if (k % 2 === 0) return part ? [{ kind: "text", text: part, style: base }] : [];
        const at = order.get(Number(part));
        return at === undefined ? [] : styled(done.groups[at], base, links);
      });
    });
  const plain = (s: string) => s.replace(MARKS, (m, n: string) => {
    const at = order.get(Number(n));
    return at === undefined ? m : inlineText(styled(done.groups[at], {}, false));
  });
  for (const ch of chapters) {
    if (ch.title.some((i) => i.kind === "text" && i.text.includes(CITE_OPEN))) {
      ch.title = write(false)(ch.title);
      ch.titleText = inlineText(ch.title).trim();
    }
    for (const blocks of [ch.blocks, ...ch.notes.map((n) => n.blocks)]) {
      restore(blocks);
      visit(blocks, write(true), plain);
    }
  }
  for (const w of opts.warnings) w.message = raw(w.message);

  if (!done.entries.length) return;
  let list = chapters.find((c) => c.type === "bibliography");
  if (!list) {
    const title = strings(opts.language).references;
    list = { id: `ch${chapters.length + 1}`, matter: "back", type: "bibliography", title: [{ kind: "text", text: title, style: {} }], titleText: title, blocks: [], notes: [] };
    chapters.push(list);
  }
  const src = list.src ?? { file: book.manifestPath, line: 1 };
  for (const e of done.entries) list.blocks.push({ kind: "paragraph", id: opts.nextId(), inlines: styled(e.runs, {}, true), src, entry: refIds.get(e.key)! });
}
