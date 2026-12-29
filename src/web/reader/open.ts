// Takes a readers' copy apart without running it: its data, and its text with only the elements a book needs.

import { asWords, type CopyData } from "../../readers/copy";

const TAGS = new Set("SECTION HEADER P H1 H2 H3 H4 H5 H6 SPAN EM STRONG S SUP SUB CODE PRE BR BLOCKQUOTE UL OL LI TABLE THEAD TBODY TR TH TD DIV FIGURE FIGCAPTION IMG".split(" "));
const SAFE: Record<string, RegExp> = {
  class: /^[a-z -]{1,40}$/,
  id: /^[sc][\d.]{1,20}$/,
  start: /^-?\d{1,6}$/,
  src: /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]*$/,
  alt: /^/,
  "aria-hidden": /^true$/,
};

function copyInto(from: Node, to: Node, doc: Document): void {
  for (const n of Array.from(from.childNodes)) {
    if (n.nodeType === 3) to.appendChild(doc.createTextNode(n.textContent ?? ""));
    if (n.nodeType !== 1) continue;
    const e = n as Element;
    if (!TAGS.has(e.tagName)) continue;
    const made = doc.createElement(e.tagName);
    for (const a of Array.from(e.attributes)) if (SAFE[a.name]?.test(a.value)) made.setAttribute(a.name, a.value);
    copyInto(e, made, doc);
    to.appendChild(made);
  }
}

/** The book of a copy, ready to read, or null when the file is not one. */
export function openCopy(html: string): { book: HTMLElement; data: CopyData } | null {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const main = parsed.getElementById("book");
  const json = parsed.getElementById("bs-copy")?.textContent;
  if (!main || !json) return null;
  try {
    const data = asCopyData(JSON.parse(json));
    if (!data) return null;
    const book = document.createElement("main");
    book.id = "book";
    book.lang = data.lang;
    copyInto(main, book, document);
    return { book, data };
  } catch {
    return null;
  }
}

function asCopyData(raw: unknown): CopyData | null {
  const r = raw as Partial<Record<keyof CopyData, unknown>> | null;
  if (r?.v !== 1 || typeof r.copy !== "string" || typeof r.book !== "string" || !Array.isArray(r.chapters)) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const strings = (v: unknown) => (Array.isArray(v) ? v.map(s) : []);
  return {
    v: 1,
    book: r.book,
    copy: r.copy,
    title: s(r.title),
    author: s(r.author),
    lang: s(r.lang) || "en",
    chapters: r.chapters.map((c: { index?: unknown; title?: unknown }) => ({ index: Number(c?.index), title: s(c?.title) })),
    titles: strings(r.titles),
    questions: strings(r.questions),
    page: s(r.page),
    words: asWords(r.words),
    credit: r.credit === true,
  };
}
