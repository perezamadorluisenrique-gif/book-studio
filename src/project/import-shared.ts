// What the Word, ODT and RTF importers share: the blocks they find, the Markdown written from them,
// the word-count guarantee and the report. Pure code, no file format in here.

import { countWords, importText, plainText, words, type ImportedBook } from "./import-text";
import type { ProjectAsset } from "./model";


/** What was left out or worth a look. Codes are turned into sentences by the screen. */
export type ReportCode = "mergedCells" | "tables" | "textBoxes" | "equations" | "comments" | "deletions" | "insertions" | "toc" | "oldPictures" | "unsupportedImages" | "imagesNoAlt";

export interface DocxReport {
  /** Each code with how many times it happened (only those that did). */
  items: { code: ReportCode; count: number }[];
  chapters: number;
  images: number;
  footnotes: number;
  /** Styles of your own that look like chapter titles; the screen asks once, then imports again with `titleStyles`. */
  titleStyles: { id: string; name: string; count: number; examples: string[] }[];
  /** The word-count guarantee: words in the Word file, words in the book, and what is missing. */
  words: WordCheck;
}

export interface WordCheck {
  source: number;
  book: number;
  /** Paragraphs of the Word file whose text is not in the book: the start of the text and the nearest heading before it. */
  missing: { texto: string; lugar: string }[];
}

export interface ImportedDocx extends ImportedBook {
  assets: ProjectAsset[];
  report: DocxReport;
  /** The Markdown the chapters were cut from (useful for tests and for debugging). */
  markdown: string;
}

const MARKDOWN_SPECIAL = /([\\*_[\]<>`])/g;
/** Signs that mean something only in pairs or before a name: "~~", "==", "%%" (which hides text) and "&copy;". */
const PAIRS = /~|={2,}|%{2,}|&(?=#?\w+;)/g;
const escapePlain = (s: string, formula = false): string => {
  const out = s.replace(MARKDOWN_SPECIAL, "\\$1").replace(PAIRS, (m) => m.replace(/./g, "\\$&"));
  return formula ? out.replace(/\$/g, "\\$") : out;
};
/** A web address, and anything glued to it, is printed as it is written: a backslash there would be printed too. */
const ADDRESS = /((?:https?:\/\/|www\.)\S+)/i;
const ADDRESS_END = /(?:https?:\/\/|www\.)\S*$/i;
const asWritten = (s: string): string => s.replace(/&(?=#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/[*$](?=\S)|=(?==)|%(?=%)/g, (c) => `&#${c.charCodeAt(0)};`);
export function escapeText(s: string, where: { inLink?: boolean; afterAddress?: boolean; formula?: boolean } = {}): string {
  if (where.inLink) return escapePlain(s, where.formula);
  const glued = where.afterAddress ? (/^\S*/.exec(s)?.[0] ?? "") : "";
  const rest = s.slice(glued.length).split(ADDRESS);
  return asWritten(glued) + rest.map((x, i) => (i % 2 ? asWritten(x) : escapePlain(x, where.formula))).join("");
}

export const SCENE = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,}|\*|#|~|[⁂❦])\s*$/;
const LEADING = /^(\s*)(#{1,6}\s|[-+]\s|>)/;
const LEADING_NUMBER = /^(\s*\d+)([.)]\s)/;
/** A line of a paragraph that Markdown would read as a heading, a list, a quote or a rule. */
const escapeStart = (l: string): string => l.replace(LEADING, "$1\\$2").replace(LEADING_NUMBER, "$1\\$2");

export interface Block {
  kind: "heading" | "paragraph" | "quote" | "list" | "pageBreak" | "skip" | "table";
  level?: number;
  /** Markdown; in a heading, plain words. */
  text: string;
  /** A heading as Markdown, with its pictures and footnote marks. */
  raw?: string;
  /** A line of its own below the block: what a heading had besides words. */
  after?: string;
  ordered?: boolean;
  depth?: number;
  title?: boolean;
  subtitle?: boolean;
  author?: boolean;
  align?: "center" | "right";
  /** Markdown lines of a table. */
  rows?: string[];
}

const END_PUNCT = /[.!?…:;»"”’)\]]$/;

/**
 * Tidy a paragraph: double spaces become one, and lines cut by hand in the middle of a sentence are joined
 * (only when more than 20 in a row end without punctuation and the lines are long, so poems keep their lines).
 */
export function cleanText(text: string): string {
  const lines = text.split("  \n").map((l) => l.replace(/[ \t]{2,}/g, " ").trim());
  if (lines.length <= 20) return lines.join("  \n");
  const out: string[] = [];
  let group: string[] = [];
  const flush = (): void => {
    const long = group.reduce((n, l) => n + l.length, 0) / group.length >= 45;
    if (group.length > 20 && long) out.push(group.join(" "));
    else out.push(...group);
    group = [];
  };
  for (const l of lines) {
    group.push(l);
    if (END_PUNCT.test(l.replace(/[*_\\]+$/, ""))) flush();
  }
  if (group.length) flush();
  return out.join("  \n");
}

export function lineSafe(text: string): string {
  return SCENE.test(text.replace(/\\([*~])/g, "$1")) ? "* * *" : escapeStart(text);
}

export interface SourcePara {
  text: string;
  place: string;
}

/** The book's Markdown without its own syntax, so only words are left. */
function plainWords(markdown: string): string {
  return markdown
    .replace(/<!-- pagebreak -->/g, "")
    .replace(/^[ \t]*(?:\d+\.|-|>)[ \t]/gm, "")
    .replace(/(\\.)|&(?:lt|amp|#\d+);/g, (m, kept?: string) => kept ?? plainText(m))
    .replace(/!\[(?:\\.|[^\]\\])*\]\(<[^>]*>\)/g, "")
    .replace(/\[((?:\\.|[^\]\\])*)\]\(<[^>]*>\)/g, "$1")
    .replace(/\[\^\d+\]:?/g, "")
    .replace(/(\\.)|<\/?(?:sup|sub|span|br)[^>]*>/g, (m, kept?: string) => kept ?? (m.startsWith("<br") ? "\n\n" : ""))
    .replace(/\{\.(?:center|right)\}/g, "")
    .replace(/\\\|/g, " ")
    .replace(/\|/g, "\n\n")
    .replace(/(\\.)|\*+|~~/g, "$1");
}

const norm = (s: string): string => words(s).join(" ").toLowerCase();

export function checkWords(source: SourcePara[], markdown: string, extra: string[]): WordCheck {
  const plain = plainWords(markdown);
  const blocks = new Set<string>();
  for (const block of plain.split(/\n{2,}/)) {
    blocks.add(norm(block));
    for (const line of block.split("\n")) blocks.add(norm(line));
  }
  const whole = ` ${norm(plain)} ${extra.map(norm).join(" ")} `;
  for (const e of extra) blocks.add(norm(e));
  const missing: WordCheck["missing"] = [];
  let sourceWords = 0;
  for (const para of source) {
    sourceWords += countWords(para.text);
    const n = norm(para.text);
    // A short paragraph must be a block of its own: inside a longer text it could match by chance.
    if (blocks.has(n) || (n.split(" ").length >= 6 && whole.includes(` ${n} `))) continue;
    missing.push({ texto: para.text.length > 80 ? `${para.text.slice(0, 77)}…` : para.text, lugar: para.place.length > 80 ? `${para.place.slice(0, 77)}…` : para.place });
  }
  return { source: sourceWords, book: countWords(plain) + extra.reduce((n, e) => n + countWords(e), 0), missing };
}


export interface Seg {
  text: string;
  b: boolean;
  i: boolean;
  /** Extra looks: s strike-through, c small caps, u superscript, d subscript. */
  x?: string;
}


/** Join segments into Markdown: adjacent text with the same bold/italic shares one pair of marks. */
export function render(c: unknown, segs: Seg[]): string {
  void c;
  const merged: Seg[] = [];
  for (const s of segs) {
    if (!s.text) continue;
    const last = merged[merged.length - 1];
    if (last && last.b === s.b && last.i === s.i && (last.x ?? "") === (s.x ?? "") && !s.text.startsWith("\uE000") && !last.text.startsWith("\uE000")) last.text += s.text;
    else merged.push({ ...s });
  }
  let out = "";
  const plain = (s: Seg | undefined): string => (s && !s.text.startsWith("\uE000") ? s.text : "");
  let inLink = false;
  // Two dollar signs in a paragraph could be read as a formula ("$5 and $10").
  const formula = merged.reduce((n, s) => n + plain(s).split("$").length - 1, 0) > 1;
  const letter = (ch: string | undefined): boolean => !!ch && /[\p{L}\p{N}\p{M}]/u.test(ch);
  for (const [at, s] of merged.entries()) {
    if (s.text === "\uE000PB") {
      out += "\uE000PB\uE000";
      continue;
    }
    if (s.text === "\uE000BR") {
      out += "  \n";
      continue;
    }
    const raw = /^\uE000RAW([\s\S]*)\uE000$/.exec(s.text);
    if (raw) {
      if (raw[1] === "[") inLink = true;
      else if (raw[1].startsWith("](")) inLink = false;
      out += raw[1];
      continue;
    }
    const lead = /^\s*/.exec(s.text)?.[0] ?? "";
    const tail = s.text.length > lead.length ? (/\s*$/.exec(s.text)?.[0] ?? "") : "";
    const core = s.text.slice(lead.length, s.text.length - tail.length);
    // Letters glued to a web address are read as part of it, stars included: those few go without bold or italics.
    const glued = !inLink && ((!lead && ADDRESS_END.test(out)) || (!tail && ADDRESS_END.test(core) && /^[^\s]/.test(plain(merged[at + 1]))));
    const mark = glued ? "" : s.b && s.i ? "***" : s.b ? "**" : s.i ? "*" : "";
    // "**Note:**text" is not bold in Markdown (a mark between a sign and a letter does not close), so the
    // stars would be printed: the sign goes outside, "**Note**:text". The same at the start.
    const beside = (o: Seg | undefined, ch: string | undefined): boolean => !!o && !!ch && /\S/.test(ch) && (o.b || o.i || letter(ch));
    const opens = !lead && mark && beside(merged[at - 1], [...plain(merged[at - 1])].pop()) ? (/^[^\p{L}\p{N}\p{M}]*/u.exec(core)?.[0] ?? "") : "";
    const closes = !tail && mark && beside(merged[at + 1], [...plain(merged[at + 1])][0]) ? (/[^\p{L}\p{N}\p{M}]*$/u.exec(core.slice(opens.length))?.[0] ?? "") : "";
    const inside = core.slice(opens.length, core.length - closes.length);
    const esc = (x: string): string => escapeText(x, { inLink, afterAddress: !lead && ADDRESS_END.test(out), formula });
    let body = inside ? `${esc(opens)}${mark}${esc(inside)}${mark}${esc(closes)}` : esc(core);
    if (core && s.x) {
      if (s.x.includes("s")) body = `~~${body}~~`;
      if (s.x.includes("c")) body = `<span class="sc">${body}</span>`;
      if (s.x.includes("u")) body = `<sup>${body}</sup>`;
      if (s.x.includes("d")) body = `<sub>${body}</sub>`;
    }
    out += core ? `${lead}${body}${tail}` : lead + tail;
  }
  return out.replace(/ {3,}\n/g, "  \n");
}


export const PAGE_BREAK = "<!-- pagebreak -->";

export const MAX_PART_BYTES = 60 * 1024 * 1024;

export interface FinishInput {
  blocks: Block[];
  /** Footnotes to write after the block at that index, as "number\uE000text". */
  notesAfter: Map<number, string[]>;
  fileName: string;
  assets: ProjectAsset[];
  counts: Map<ReportCode, number>;
  footnotes: number;
  source: SourcePara[];
  titleStyles: DocxReport["titleStyles"];
  meta: { title?: string; creator?: string; lang?: string };
}

/** The computer's or the program's name, which Word saves as the author when nobody wrote one. */
const NOT_AN_AUTHOR = /^(?:python-docx|un-?named|unknown( author)?|desconocido|autor|author|(?:microsoft|windows|office|ms)( office)? ?(?:user|usuario)?|user|usuario|admin(?:istrator|istrador)?|owner|pc|dell|hp|lenovo|asus|acer|toshiba|samsung|apple|docx4j|apache poi|openpyxl)$|^[a-z]+\d+$|^\S*[-_]pc$/i;
export const realAuthor = (name: string | undefined): string | undefined => (name && !NOT_AN_AUTHOR.test(name.trim()) ? name : undefined);

/**
 * Titles, subtitles and headings that are not used as such, so that none of their words is lost:
 * the Title style on several lines in a row is one title; on later lines it is a chapter title (Google Docs users do this);
 * a whole paragraph, or only a picture, in a heading style is text. A footnote mark in a title moves to the paragraph below.
 */
function settle(blocks: Block[]): Block[] {
  const levels = blocks.filter((b) => b.kind === "heading" && b.text.length <= LONGEST_HEADING && !/^!\[[^\]]*\]\(<[^>]*>\)$/.test(b.text)).map((b) => b.level ?? 1);
  const top = levels.length ? Math.min(...levels) : 1;
  const run = { title: 0, subtitle: 0, author: 0 };
  const first: Partial<Record<keyof typeof run, string>> = {};
  let before: keyof typeof run | undefined;
  let marks = "";
  return blocks.map((b, at) => {
    if (b.kind === "skip" || b.kind === "pageBreak") return b;
    const now = b.title ? "title" : b.subtitle ? "subtitle" : b.author ? "author" : undefined;
    const again = now !== undefined && now === before;
    before = now;
    if (b.kind === "heading") {
      const text = b.text.replace(/!\[[^\]]*\]\(<[^>]*>\)|\[\^\d+\]/g, "").trim();
      if (text.length > LONGEST_HEADING || !text) return { kind: "paragraph", text: b.raw ?? escapeText(b.text) };
      const pictures = b.text.match(/!\[[^\]]*\]\(<[^>]*>\)/g) ?? [];
      marks = (b.text.match(/\[\^\d+\]/g) ?? []).join("");
      const next = blocks[at + 1];
      const below = next?.kind === "paragraph" && !next.title && !next.subtitle && !next.author;
      const after = [...pictures, ...(marks && !below ? [marks] : [])].join("\n\n");
      if (!below) marks = "";
      return { ...b, text, ...(after ? { after } : {}) };
    }
    if (marks && b.kind === "paragraph" && !now) {
      const moved = { ...b, text: b.text + marks };
      marks = "";
      return moved;
    }
    if (!now) return b;
    if (now === "subtitle" && b.text.length > LONGEST_HEADING) return { kind: "paragraph", text: b.text };
    if (!again) run[now]++;
    if (run[now] === 1) {
      first[now] ??= b.text;
      return b;
    }
    // The book's title once more on an inner page is not a chapter.
    if (now === "title" && b.text !== first.title) return { kind: "heading", level: top, raw: b.text, text: plainText(b.text) };
    return { kind: "paragraph", text: b.text, align: "center" };
  });
}

const LONGEST_HEADING = 200;

/** Write the blocks as Markdown, cut it into chapters and add the report. */
export function finishImport(f: FinishInput): ImportedDocx {
  const { notesAfter } = f;
  const blocks = settle(f.blocks);
  // Which heading level starts a chapter: the highest one the document uses (1, 2 or 3).
  const levels = blocks.filter((b) => b.kind === "heading").map((b) => b.level ?? 1);
  const top = levels.length ? Math.min(...levels) : 1;
  const lines: string[] = [];
  let title: string | undefined;
  let author: string | undefined;
  let subtitle: string | undefined;
  const metaText: string[] = [];
  blocks.forEach((b, idx) => {
    const extra = notesAfter.get(idx);
    if (b.kind === "skip") return;
    if (b.kind === "pageBreak") lines.push(PAGE_BREAK, "");
    else if (b.kind === "heading") lines.push(`${"#".repeat(Math.min(4, Math.max(1, (b.level ?? 1) - top + 1)))} ${b.text}`, "");
    else if (b.title) {
      metaText.push(b.text);
      title = [title, plainText(b.text)].filter(Boolean).join(" ");
    } else if (b.author) {
      metaText.push(b.text);
      author = [author, plainText(b.text)].filter(Boolean).join(", ");
    } else if (b.subtitle) {
      metaText.push(b.text);
      subtitle = [subtitle, plainText(b.text)].filter(Boolean).join(" ");
    } else if (b.kind === "quote") lines.push(...b.text.split("  \n").map((l, k, all) => `> ${l}${k < all.length - 1 ? "  " : ""}`), "");
    else if (b.kind === "list") {
      lines.push(`${"    ".repeat(Math.min(b.depth ?? 0, 4))}${b.ordered ? "1." : "-"} ${b.text.replace(/ {2}\n/g, " ")}`);
      const next = blocks.slice(idx + 1).find((x) => x.kind !== "skip");
      if (next?.kind !== "list" || next.ordered !== b.ordered) lines.push("");
    } else if (b.kind === "table") lines.push(...(b.rows ?? []), "");
    else {
      const cut = b.text.split("  \n");
      const safe = cut.length > 1 ? cut.map((l) => escapeStart(l).replace(/^(\s*)([-=]+\s*)$/, "$1\\$2")).join("  \n") : lineSafe(b.text);
      lines.push(b.align && safe !== "* * *" ? `${safe} {.${b.align}}` : safe, "");
    }
    if (b.after) lines.push(b.after, "");
    if (extra) {
      for (const e of extra) {
        const [num, text] = e.split("\uE000");
        lines.push(`[^${num}]: ${text}`, "");
      }
    }
  });
  // Page breaks next to a chapter start, or at the ends of the book, add nothing: drop them.
  let markdown = lines.join("\n").replace(/\uE000PB\uE000/g, "").replace(/\n{3,}/g, "\n\n");
  markdown = markdown
    .split("\n")
    .filter((l, i, a) => !(l === PAGE_BREAK && (/^#{1,} /.test(a[i + 2] ?? "") || i === 0)))
    .join("\n");

  const assets = f.assets.filter((a) => a.data.byteLength > 0);
  const book = importText(markdown, f.fileName);
  const langCode = f.meta.lang ? /^[a-z]{2,3}/i.exec(f.meta.lang)?.[0]?.toLowerCase() : undefined;
  const items = (["tables", "mergedCells", "textBoxes", "equations", "comments", "deletions", "insertions", "toc", "oldPictures", "unsupportedImages", "imagesNoAlt"] as ReportCode[])
    .map((code) => ({ code, count: f.counts.get(code) ?? 0 }))
    .filter((i) => i.count > 0);
  return {
    ...book,
    title: title ?? f.meta.title ?? book.title,
    author: book.author ?? author ?? realAuthor(f.meta.creator),
    subtitle,
    language: book.language ?? langCode,
    assets,
    markdown,
    report: { items, chapters: book.chapters.length, images: assets.length, footnotes: f.footnotes, titleStyles: f.titleStyles, words: checkWords(f.source, markdown, metaText) },
  };
}
