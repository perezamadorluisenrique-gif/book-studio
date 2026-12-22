// Reads BibTeX and BibLaTeX files (as Zotero with Better BibTeX, JabRef or Mendeley write them).

import { decodeLatex, sentenceCase, unprotect } from "./latex";
import { parseDate } from "./dates";
import type { Library, Name, PartialDate, Reference, RefKind } from "./types";

interface RawEntry {
  type: string;
  key: string;
  line: number;
  fields: Map<string, string>;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const KINDS: Record<string, RefKind> = {
  article: "article", periodical: "article", suppperiodical: "article", review: "article",
  book: "book", mvbook: "book", collection: "book", mvcollection: "book", proceedings: "book", mvproceedings: "book", booklet: "book", manual: "book", reference: "book", mvreference: "book",
  inbook: "chapter", incollection: "chapter", inreference: "chapter", suppbook: "chapter", suppcollection: "chapter", bookinbook: "chapter", inproceedings: "chapter", conference: "chapter",
  phdthesis: "thesis", mastersthesis: "thesis", thesis: "thesis",
  techreport: "report", report: "report",
  online: "webpage", electronic: "webpage", www: "webpage",
  legislation: "law", jurisdiction: "law", legal: "law",
};

/** The entries of the file with their fields still in LaTeX. */
function readEntries(text: string, problems: Library["problems"]): RawEntry[] {
  const entries: RawEntry[] = [];
  const macros = new Map<string, string>(MONTHS.map((m) => [m, m]));
  let i = 0;
  let lineAt = 0;
  let line = 1;
  const lineOf = (pos: number) => {
    for (; lineAt < pos; lineAt++) if (text[lineAt] === "\n") line++;
    return line;
  };
  const space = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text[i] !== "%") return;
      while (i < text.length && text[i] !== "\n") i++;
    }
  };
  /** A `{…}` or `"…"` value from its opening mark; null when it never closes. */
  const quoted = (): string | null => {
    const close = text[i] === '"' ? '"' : "}";
    const from = ++i;
    let depth = 0;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (ch === "\\") i++;
      else if (depth === 0 && ch === close) return text.slice(from, i++);
      else if (ch === "{") depth++;
      else if (ch === "}") depth--;
      if (depth < 0) return null;
    }
    return null;
  };
  const value = (): string | null => {
    let out = "";
    for (;;) {
      space();
      if (text[i] === "{" || text[i] === '"') {
        const v = quoted();
        if (v === null) return null;
        out += v;
      } else {
        const word = /^[^\s,#{}"()=]+/.exec(text.slice(i, i + 200))?.[0];
        if (!word) return null;
        i += word.length;
        out += /^\d+$/.test(word) ? word : (macros.get(word.toLowerCase()) ?? word);
      }
      space();
      if (text[i] !== "#") return out;
      i++;
    }
  };
  while (i < text.length) {
    const at = text.indexOf("@", i);
    if (at < 0) break;
    i = at + 1;
    const head = /^(\w+)\s*([{(])/.exec(text.slice(i, i + 80));
    // An "@" in free text between entries is a comment in BibTeX.
    if (!head) continue;
    const type = head[1].toLowerCase();
    i += head[0].length;
    if (type === "comment" || type === "preamble") {
      i--;
      if (text[i] === "{") quoted();
      continue;
    }
    const entryLine = lineOf(at);
    const bad = (what: string) => {
      problems.push({ message: what, line: entryLine });
      // Pick up again at the next line that starts an entry.
      const next = text.slice(i).search(/(?:^|\n)\s*@\w+\s*[{(]/);
      i = next < 0 ? text.length : i + next;
    };
    if (type === "string") {
      space();
      const name = /^[^\s=]+/.exec(text.slice(i, i + 200))?.[0] ?? "";
      i += name.length;
      space();
      if (text[i] === "=") {
        i++;
        const v = value();
        if (v !== null) macros.set(name.toLowerCase(), v);
      }
      continue;
    }
    space();
    const key = /^[^,\s}]*/.exec(text.slice(i, i + 400))?.[0] ?? "";
    i += key.length;
    space();
    if (!key || (text[i] !== "," && text[i] !== "}" && text[i] !== ")")) {
      bad("An entry has no citation key.");
      continue;
    }
    const entry: RawEntry = { type, key, line: entryLine, fields: new Map() };
    let broken = false;
    while (i < text.length) {
      space();
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "}" || text[i] === ")") {
        i++;
        break;
      }
      const name = /^[\w:+-]+/.exec(text.slice(i, i + 200))?.[0];
      if (!name) {
        broken = true;
        break;
      }
      i += name.length;
      space();
      if (text[i] !== "=") {
        broken = true;
        break;
      }
      i++;
      const v = value();
      if (v === null) {
        broken = true;
        break;
      }
      if (!entry.fields.has(name.toLowerCase())) entry.fields.set(name.toLowerCase(), v);
    }
    // What was read before the mistake is still usable.
    if (broken) bad(`The entry "${key}" is not closed or has a badly written field.`);
    entries.push(entry);
  }
  return entries;
}

/** Split on ` and ` outside braces. */
function splitNames(src: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === "{") depth++;
    else if (src[i] === "}") depth--;
    else if (depth === 0 && /\s/.test(src[i]) && /^\s+and\s/i.test(src.slice(i, i + 40))) {
      out.push(src.slice(from, i));
      i += /^\s+and/i.exec(src.slice(i))![0].length;
      from = i;
    }
  }
  out.push(src.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Split on commas (or spaces) outside braces. */
function splitTop(src: string, sep: RegExp): string[] {
  const out = [""];
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\\") {
      out[out.length - 1] += ch + (src[++i] ?? "");
      continue;
    }
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (depth === 0 && sep.test(ch)) out.push("");
    else out[out.length - 1] += ch;
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

const tidy = (s: string) => s.replace(/[ \t\n]+/g, " ").trim();
const text = (s: string) => tidy(unprotect(decodeLatex(s)));

export function parseName(raw: string): Name {
  const whole = /^\{([\s\S]*)\}$/.exec(raw);
  if (whole && splitTop(raw, /\s/).length === 1 && !raw.startsWith("{\\")) return { family: text(whole[1]), given: "", literal: true };
  // Better BibTeX's extended form: family=Fuente, given=Ana, prefix=de la.
  if (/(^|,)\s*family\s*=/i.test(raw)) {
    const parts = new Map(splitTop(raw, /,/).map((p) => p.split(/=(.*)/s, 2).map((x) => x.trim()) as [string, string]));
    const get = (k: string) => text((parts.get(k) ?? "").replace(/^"|"$/g, ""));
    return { family: [get("prefix"), get("family")].filter(Boolean).join(" "), given: get("given"), ...(get("suffix") ? { suffix: get("suffix") } : {}) };
  }
  const commas = splitTop(raw, /,/);
  if (commas.length >= 3) return { family: text(commas[0]), given: text(commas.slice(2).join(" ")), suffix: text(commas[1]) };
  if (commas.length === 2) return { family: text(commas[0]), given: text(commas[1]) };
  const words = splitTop(raw, /\s/);
  if (words.length === 1) return { family: text(words[0]), given: "", literal: true };
  // "Ludwig van Beethoven": the surname starts at the first lower-case word, else it is the last word.
  let at = words.findIndex((w, k) => k > 0 && k < words.length - 1 && /^\p{Ll}/u.test(text(w)));
  if (at < 0) at = words.length - 1;
  return { family: text(words.slice(at).join(" ")), given: text(words.slice(0, at).join(" ")) };
}

function names(src: string | undefined): { list: Name[]; cut: boolean } {
  if (!src?.trim()) return { list: [], cut: false };
  const all = splitNames(src);
  const list = all.filter((n) => !/^others$/i.test(n)).map(parseName);
  return { list, cut: list.length < all.length };
}

export function parseBibtex(source: string): Library {
  const problems: Library["problems"] = [];
  const raw = readEntries(source.replace(/\r\n?/g, "\n"), problems);
  const byKey = new Map(raw.map((e) => [e.key.toLowerCase(), e]));
  const refs = new Map<string, Reference>();
  // Capitals are lowered only in a file that marks the ones to keep (`{New York}`), as Zotero does; without
  // those marks nobody can tell a name from a common word, so the titles stay as written.
  const marked = raw.some((e) => TITLES.some((f) => /\{[^{}\\]*\p{Lu}/u.test(e.fields.get(f) ?? "")));
  for (const e of raw) {
    if (e.type === "xdata" || e.type === "set") continue;
    if (refs.has(e.key)) {
      problems.push({ message: `The key "${e.key}" is used twice; the first one is kept.`, line: e.line });
      continue;
    }
    refs.set(e.key, toReference(e, byKey, marked));
  }
  problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { refs, problems };
}

const TITLES = ["title", "subtitle", "booktitle", "maintitle", "booksubtitle"];
const UNPUBLISHED = /unpublished|manuscript|manuscrito|in[ée]dit|no publicad/i;

function toReference(e: RawEntry, byKey: Map<string, RawEntry>, marked: boolean): Reference {
  const parent = byKey.get((e.fields.get("crossref") ?? "").trim().toLowerCase());
  const kind0 = KINDS[e.type];
  const inherited = (name: string): string | undefined => {
    if (!parent || parent === e) return undefined;
    // A chapter takes the book's title as its container, never as its own title or author.
    if (name === "booktitle") return parent.fields.get("booktitle") ?? parent.fields.get("title");
    if (name === "booksubtitle") return parent.fields.get("booktitle") ? undefined : parent.fields.get("subtitle");
    if (["title", "subtitle", "shorttitle", "author", "pages", "doi", "url", "crossref"].includes(name)) return undefined;
    return parent.fields.get(name);
  };
  const field = (...ns: string[]): string | undefined => {
    for (const n of ns) {
      const v = e.fields.get(n) ?? inherited(n);
      if (v?.trim()) return v;
    }
    return undefined;
  };
  const get = (...ns: string[]): string | undefined => {
    const v = field(...ns);
    return v === undefined ? undefined : text(v) || undefined;
  };
  // BibLaTeX separates several places with " and ".
  const listOf = (...ns: string[]): string | undefined => {
    const v = field(...ns);
    return v === undefined ? undefined : splitNames(v).map(text).join("; ") || undefined;
  };

  const howpublished = get("howpublished");
  const url = (get("url") ?? (/^https?:\/\//i.test(howpublished ?? "") ? howpublished : undefined))?.trim();
  // Better BibTeX gives a paper with no proceedings only the name of the conference.
  const inBook = field("booktitle", "maintitle", "journaltitle", "journal") ? undefined : get("eventtitle");
  // A paper on arXiv that no journal or book holds yet.
  const arxiv = /^arxiv$/i.test(get("eprinttype", "archiveprefix") ?? "") && !field("booktitle", "journaltitle", "journal") ? get("eprint")?.replace(/^arxiv:\s*/i, "") : undefined;
  const kind: RefKind = arxiv ? "document" : kind0 === "chapter" && !inBook && !field("booktitle", "maintitle", "journaltitle", "journal") ? "document" : kind0 ?? (e.type === "misc" && url && !field("publisher") ? "webpage" : field("booktitle") ? "chapter" : "document");
  const language = get("langid", "language", "hyphenation");
  // Laws carry their own capitals; every other English title is set as a sentence.
  const cased = (raw: string | undefined, sub: string | undefined): string => {
    const main = raw ? decodeLatex(raw) : "";
    const joined = sub ? `${main}${/[?!.:]$/.test(unprotect(main)) ? " " : ": "}${decodeLatex(sub)}` : main;
    return tidy(unprotect(kind === "law" || !marked ? joined : sentenceCase(joined, language)));
  };
  const plainTitle = (raw: string | undefined, sub: string | undefined) => {
    const t = raw ? text(raw) : "";
    return sub ? `${t}: ${text(sub)}` : t;
  };

  const authors = names(field("author"));
  const editors = names(field("editor"));
  const date: PartialDate | undefined = parseDate(get("date") ?? "") ?? parseDate(bibtexDate(get("year"), get("month"), get("day")));
  const doi = get("doi")?.replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, "");
  const journal = plainTitle(field("journaltitle", "journal"), field("journalsubtitle"));
  const book = cased(field("booktitle", "maintitle"), field("booktitle") ? field("booksubtitle") : undefined);
  const site = kind === "webpage" ? get("eventtitle", "organization", "titleaddon") : undefined;
  const genre = get("type");
  const container = kind === "article" || kind === "law" ? journal || book : kind === "webpage" ? site || journal || book : book || journal || inBook;
  const out: Reference = {
    key: e.key,
    kind,
    authors: authors.list,
    editors: editors.list,
    translators: names(field("translator")).list,
    title: cased(field("title"), field("subtitle")),
  };
  if (authors.cut) out.authorsCut = true;
  if (editors.cut) out.editorsCut = true;
  const set = <K extends keyof Reference>(k: K, v: Reference[K] | undefined) => {
    if (v !== undefined && v !== "") out[k] = v;
  };
  set("issued", date);
  set("original", parseDate(get("origdate", "origyear") ?? ""));
  set("accessed", parseDate(get("urldate") ?? ""));
  set("shortTitle", get("shorttitle"));
  set("container", container);
  set("containerShort", kind === "article" ? get("shortjournal") : undefined);
  // Not split: "Harper and Row" is one house far more often than two.
  set("publisher", get("publisher", "institution", "school") ?? (kind === "webpage" ? undefined : get("organization")));
  set("place", listOf("location", "address"));
  set("edition", get("edition"));
  set("volume", get("volume"));
  if (kind === "article") set("issue", get("number", "issue"));
  else if (arxiv) set("number", `arXiv:${arxiv}`);
  else set("number", get("number"));
  set("pages", get("pages")?.replace(/\s*[-–—]+\s*/g, "-"));
  if (kind === "article" && !out.pages && get("eid")) {
    out.pages = get("eid");
    out.articleNumber = true;
  }
  // BibLaTeX's own type names are not words to print.
  if (genre && /^(phdthesis|phd)$/i.test(genre)) out.degree = "phd";
  else if (genre && /^(mathesis|mastersthesis)$/i.test(genre)) out.degree = "master";
  else if (genre && !/^(techreport|resreport|report|bathesis|candthesis)$/i.test(genre)) out.genre = genre;
  if (kind === "thesis" && !out.genre && !out.degree) out.degree = e.type === "mastersthesis" ? "master" : "phd";
  if (e.type === "dataset") out.genre ??= "Data set";
  if (e.type === "software") out.genre ??= "Computer software";
  set("archive", kind === "thesis" ? get("eprinttype", "library", "titleaddon") : undefined);
  set("doi", doi);
  set("url", url ?? (arxiv && !doi ? `https://arxiv.org/abs/${arxiv}` : undefined));
  if (arxiv) out.publisher ??= "arXiv";
  const how = howpublished === url ? undefined : howpublished;
  const status = [how, get("note")].find((t) => t && UNPUBLISHED.test(t));
  if (kind === "document" && status) out.genre ??= status;
  else if (kind === "document" && how) out.publisher ??= how;
  set("isbn", get("isbn")?.split(/[\s;,]+/)[0]);
  return out;
}

function bibtexDate(year: string | undefined, month: string | undefined, day: string | undefined): string {
  if (!year) return "";
  const m = month ? (MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1 || Number(month) || 0) : 0;
  if (!/^\d{4}$/.test(year) || !m) return year;
  return `${year}-${String(m).padStart(2, "0")}${Number(day) ? `-${String(Number(day)).padStart(2, "0")}` : ""}`;
}
