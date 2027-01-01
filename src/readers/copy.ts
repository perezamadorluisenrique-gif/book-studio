// The readers' copy: the whole book as one web page file that a beta reader opens in a browser and comments on,
// sentence by sentence, with no account and no server. Pure: the caller gives the reader's own script and styles
// (built from src/web/reader/) and, if it can, a way to make pictures smaller.

import { chapterLabel, partHeading } from "../engine/i18n";
import { inlineText, type Block, type Book, type Chapter, type ImageAsset, type Inline, type SourceRef } from "../engine/model";
import { sentencesOf } from "./sentences";
import { READER_EN, type ReaderWords } from "./text";

/** One thing a reader can comment on: a sentence, a heading, a picture. */
export interface Sentence {
  /** Chapter index in the book, a dot and a number that counts through the chapter: "3.12". */
  sid: string;
  text: string;
  /** The chapter's title as the copy shows it. */
  chapter: string;
  /** The block it belongs to; sentences of one paragraph share it. */
  block: string;
  src?: SourceRef;
}

export interface CopyData {
  v: 1;
  book: string;
  copy: string;
  title: string;
  author: string;
  /** The book's language and the one the reader's screens are in. */
  lang: string;
  chapters: { index: number; title: string }[];
  /** All the chapter titles, by index: the copy may leave out the last ones. */
  titles: string[];
  questions: string[];
  /** Where a phone opens the copy. */
  page: string;
  words: ReaderWords;
  /** Whether the copy ends with "Made with Book Studio"; the author can leave it out. */
  credit?: boolean;
}

/** Where "Made with Book Studio" leads. A fixed address, never one read from a copy. */
export const CREDIT_URL = "https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=readers-copy";

export interface CopyOptions {
  book: string;
  copy: string;
  /** The author's words to the readers, and the questions they answer at the end. */
  note: string;
  questions: string[];
  credit?: boolean;
  /** Index of the last chapter to include; every chapter when absent. */
  last?: number;
  page: string;
  words: ReaderWords;
  /** The language of `words`. */
  wordsLang: string;
  client: ReaderClient;
  /** A picture as a data: address, smaller when it can be. */
  picture?: (image: ImageAsset) => Promise<string>;
}

/** The reader's program, made by the build: its script, that script's CSP hash and its styles. */
export interface ReaderClient {
  js: string;
  hash: string;
  css: string;
}

/** The words a copy carries; one a newer page asks for and an older copy lacks comes out in English. */
export function asWords(raw: unknown): ReaderWords {
  const r = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(READER_EN).map(([k, en]) => [k, typeof r[k] === "string" ? r[k] : en])) as ReaderWords;
}

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What the copy calls a chapter: its title, or "Chapter One" when it has none. */
export function chapterTitle(c: Chapter, lang: string): string {
  if (c.type === "part") return partHeading(c, lang).full;
  return c.titleText || (c.number ? chapterLabel(c.number, lang, "word", true) : "—");
}

/** Walks a chapter in reading order, numbering what can be commented on. The copy and the author's view share it. */
class Walker {
  readonly sentences: Sentence[] = [];
  private n = 0;

  constructor(
    private index: number,
    private chapter: string,
    private lang: string,
    private pictures: Map<string, string>,
  ) {}

  private span(text: string, block: string, src: SourceRef | undefined, inner: string): string {
    const sid = `${this.index}.${this.n++}`;
    this.sentences.push({ sid, text, chapter: this.chapter, block, src });
    return `<span class="s" id="s${sid}">${inner}</span>`;
  }

  /** Text cut into sentences, each in its own span; bold, notes and line breaks stay where they were. */
  inlines(inlines: Inline[], block: string, src: SourceRef | undefined, numbers: Map<string, number>, whole = false): string {
    const text = inlineText(inlines);
    const spans = whole ? sentencesOf(text, this.lang).slice(0, 1).map((s) => ({ start: s.start, end: text.trimEnd().length })) : sentencesOf(text, this.lang);
    let out = "";
    let at = 0;
    for (const [i, s] of spans.entries()) {
      out += piece(inlines, at, s.start, numbers, false);
      const plain = text.slice(s.start, s.end).replace(/\s+/g, " ");
      out += this.span(plain, block, src, piece(inlines, s.start, s.end, numbers, true));
      at = s.end;
      if (i === spans.length - 1) out += piece(inlines, at, text.length, numbers, false);
    }
    return spans.length ? out : piece(inlines, 0, text.length, numbers, false);
  }

  title(c: Chapter): string {
    const label = c.type === "chapter" && c.number && c.titleText ? `<p class="label">${esc(chapterLabel(c.number, this.lang, "word", true))}</p>` : "";
    const heading = this.span(this.chapter, `${c.id}-title`, c.src, esc(this.chapter));
    return `${label}<h2>${heading}</h2>${c.subtitle ? `<p class="sub">${esc(c.subtitle)}</p>` : ""}`;
  }

  blocks(blocks: Block[], numbers: Map<string, number>): string {
    return blocks.map((b) => this.block(b, numbers)).join("\n");
  }

  private block(b: Block, numbers: Map<string, number>): string {
    switch (b.kind) {
      case "paragraph":
        return `<p${b.align ? ` class="${b.align}"` : ""}>${this.inlines(b.inlines, b.id, b.src, numbers)}</p>`;
      case "heading": {
        const tag = `h${Math.min(Math.max(b.level, 3), 6)}`;
        return `<${tag}>${this.inlines(b.inlines, b.id, b.src, numbers, true)}</${tag}>`;
      }
      case "sceneBreak":
        return `<p class="break" aria-hidden="true">* * *</p>`;
      case "pageBreak":
        return "";
      case "blockquote":
        return `<blockquote>${this.blocks(b.blocks, numbers)}</blockquote>`;
      case "list": {
        const items = b.items.map((item, i) => `<li>${b.tasks && b.tasks[i] !== null ? (b.tasks[i] ? "☑ " : "☐ ") : ""}${this.blocks(item, numbers)}</li>`).join("");
        return b.ordered ? `<ol start="${b.start}">${items}</ol>` : `<ul>${items}</ul>`;
      }
      case "code":
        return `<pre>${this.span(b.text.replace(/\s+/g, " ").trim(), b.id, b.src, esc(b.text))}</pre>`;
      case "image":
        return this.image(b.image, b.id, b.src);
      case "table": {
        const row = (cells: Inline[][], tag: string) => `<tr>${cells.map((c) => `<${tag}>${this.inlines(c, b.id, b.src, numbers)}</${tag}>`).join("")}</tr>`;
        return `<div class="table"><table>${b.header.length ? `<thead>${row(b.header, "th")}</thead>` : ""}<tbody>${b.rows.map((r) => row(r, "td")).join("")}</tbody></table></div>`;
      }
    }
  }

  image(image: { path: string; target: string; alt: string; caption?: string; decorative: boolean }, block: string, src?: SourceRef): string {
    const data = this.pictures.get(image.path);
    const alt = image.decorative ? "" : image.alt;
    const name = image.caption || alt || image.target.split("/").pop() || image.target;
    return `<figure>${this.span(name, block, src, data ? `<img src="${data}" alt="${esc(alt)}">` : `<em>${esc(name)}</em>`)}${image.caption && data ? `<figcaption>${esc(image.caption)}</figcaption>` : ""}</figure>`;
  }

  notes(c: Chapter, numbers: Map<string, number>): string {
    if (!c.notes.length) return "";
    return `<section class="notes">${c.notes.map((n) => `<div class="note"><span class="num">${n.number}</span><div>${this.blocks(n.blocks, numbers)}</div></div>`).join("")}</section>`;
  }
}

/** The part of the inlines between two offsets of their plain text. Note calls sit with the words before them. */
function piece(inlines: Inline[], from: number, to: number, numbers: Map<string, number>, sentence: boolean): string {
  let out = "";
  let at = 0;
  for (const [k, i] of inlines.entries()) {
    if (i.kind === "noteRef") {
      if (at <= to && (at > from || (at === 0 && from === 0 && !sentence))) out += `<sup>${inlines[k - 1]?.kind === "noteRef" ? "," : ""}${numbers.get(i.noteId) ?? "*"}</sup>`;
      continue;
    }
    const length = i.kind === "break" ? 1 : i.text.length;
    const a = Math.max(from, at);
    const b = Math.min(to, at + length);
    if (b > a) out += i.kind === "break" ? "<br>" : styled(esc(i.text.slice(a - at, b - at)), i.style);
    at += length;
  }
  return out;
}

function styled(html: string, s: Extract<Inline, { kind: "text" }>["style"]): string {
  let out = html;
  if (s.code) out = `<code>${out}</code>`;
  if (s.smallCaps) out = `<span class="sc">${out}</span>`;
  if (s.sup) out = `<sup>${out}</sup>`;
  if (s.sub) out = `<sub>${out}</sub>`;
  if (s.strike) out = `<s>${out}</s>`;
  if (s.bold) out = `<strong>${out}</strong>`;
  if (s.italic) out = `<em>${out}</em>`;
  return out;
}

const none = new Map<string, string>();

function walk(book: Book, index: number, pictures: Map<string, string>): { html: string; sentences: Sentence[]; title: string } {
  const c = book.chapters[index];
  const lang = book.meta.language;
  const title = chapterTitle(c, lang);
  const w = new Walker(index, title, lang, pictures);
  const numbers = new Map(c.notes.map((n) => [n.id, n.number]));
  const opener = c.openerImage ? w.image(c.openerImage, `${c.id}-opener`, c.src) : "";
  const html = `${opener}${w.title(c)}\n${w.blocks(c.blocks, numbers)}${w.notes(c, numbers)}`;
  return { html, sentences: w.sentences, title };
}

/** Everything in the book a comment can point at, in reading order. */
export function sentencesOfBook(book: Book): Sentence[] {
  return book.chapters.flatMap((_, i) => walk(book, i, none).sentences);
}

function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export const asData = (image: ImageAsset): Promise<string> => Promise.resolve(`data:${image.mime};base64,${base64(image.bytes)}`);

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

export async function buildCopy(book: Book, o: CopyOptions): Promise<string> {
  const { meta } = book;
  const count = Math.min((o.last ?? Infinity) + 1, book.chapters.length);
  const picked = book.chapters.slice(0, count);

  const paths = new Set<string>();
  const collect = (blocks: Block[]): void => {
    for (const b of blocks) {
      if (b.kind === "image") paths.add(b.image.path);
      else if (b.kind === "blockquote") collect(b.blocks);
      else if (b.kind === "list") b.items.forEach(collect);
    }
  };
  for (const c of picked) {
    collect(c.blocks);
    for (const n of c.notes) collect(n.blocks);
    if (c.openerImage) paths.add(c.openerImage.path);
  }
  const pictures = new Map<string, string>();
  for (const path of paths) {
    const asset = book.images.get(path);
    if (asset) pictures.set(path, await (o.picture ?? asData)(asset));
  }

  const chapters: { index: number; title: string }[] = [];
  const body = picked
    .map((_, i) => {
      const { html, title } = walk(book, i, pictures);
      chapters.push({ index: i, title });
      return `<section class="chapter" id="c${i}">\n${html}\n</section>`;
    })
    .join("\n");

  const author = meta.authors.join(", ");
  const data: CopyData = { v: 1, book: o.book, copy: o.copy, title: meta.title, author, lang: meta.language, chapters, titles: chapters.map((c) => c.title), questions: o.questions, page: o.page, words: o.words, credit: o.credit };
  // "<" is written as an escape so nothing in the book can close the script element.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const w = o.words;
  const page = esc(o.page);
  const steps = [w.phone1, w.phone2, w.phone3].map((s) => `<li>${esc(s).replace("{page}", `<a href="${page}">${page}</a>`)}</li>`).join("");

  return `<!doctype html>
<html lang="${esc(o.wordsLang)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${o.client.hash}'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(meta.title)}</title>
<style>${o.client.css}</style>
</head>
<body>
<aside id="nojs"><strong>${esc(w.phoneTitle)}</strong><ol>${steps}</ol></aside>
<main id="book" lang="${esc(meta.language)}">
<header class="front"><h1>${esc(meta.title)}</h1>${meta.subtitle ? `<p class="sub">${esc(meta.subtitle)}</p>` : ""}${author ? `<p class="by">${esc(author)}</p>` : ""}</header>
${o.note.trim() ? `<section class="letter">${paragraphs(o.note)}</section>` : ""}
${body}
</main>
<script type="application/json" id="bs-copy">${json}</script>
<script>${o.client.js}</script>
</body>
</html>
`;
}
