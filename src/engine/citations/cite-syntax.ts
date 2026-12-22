// Finds Pandoc-style citations in a line of a note: [@key, p. 33; see @other], @key [p. 33], [-@key].

import type { Marked } from "./types";

export interface CiteItem {
  key: string;
  /** Words before the author: "see", "véase". */
  prefix: Marked;
  /** What follows: "p. 33", "cap. 2". */
  suffix: Marked;
  /** A comma goes before the suffix. */
  comma: boolean;
  /** `-@key`: the author is already in the sentence. */
  suppress: boolean;
}

export interface CiteGroup {
  /** As written in the note. */
  raw: string;
  /** `@key` in running text: the author is part of the sentence. */
  narrative: boolean;
  items: CiteItem[];
}

const WORD = "\\p{L}\\p{N}_";
/** A key ends in a letter or digit, so the full stop of the sentence is never part of it. */
const KEY = `(?:\\{[^{}\\s]+\\}|[${WORD}](?:[${WORD}]|[:.#$%&+?<>~/-]+(?=[${WORD}]))*)`;
const ITEM = new RegExp(`^([\\s\\S]*?)(^|[^${WORD}.\\\\/@-])(-?)@(${KEY})([\\s\\S]*)$`, "u");
const LOCATOR = /^(p|pp|pág|págs|pag|pags|cap|caps|chap|chaps|ch|vol|vols|sec|secs|art|arts|fig|figs|tabla|table|n|nn|nota|note|párr|párrs|para|paras|§+|¶+|l|ll|v|vv|libro|book|parte|part|cols?|f|ff|fol|fols|s\. v)\.?\s*[\divxlc]/i;
/** Links and images with an address, bracketed citations, and keys in the text, in that order of preference. */
const FIND = new RegExp(`\\\\@|\\[[^\\[\\]]*\\]\\([^()\\s]*\\)|\\[[^\\[\\]]*@[^\\[\\]]*\\](?!\\()|-?@${KEY}(?: \\[[^\\[\\]@]*\\](?![(\\[:]))?`, "gu");

/** `*word*` → italic; a backslash only protects the next sign. */
const words = (s: string): Marked =>
  s
    .replace(/\*+([^*]+)\*+/g, "<i>$1</i>")
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[,.;:])/g, "$1<i>$2</i>")
    .replace(/\\([^\p{L}\p{N}\s])/gu, "$1")
    .replace(/\s+/g, " ");

function suffixOf(src: string): { suffix: Marked; comma: boolean } {
  const s = src.trim().replace(/^\{([^{}]*)\}/, "$1");
  const comma = s.startsWith(",");
  let rest = s.replace(/^,\s*/, "").replace(/^\{([^{}]*)\}/, "$1").trim();
  // A bare number is a page.
  if (/^\d+(\s*[-–]\s*\d+)?(\s*,\s*\d+(\s*[-–]\s*\d+)?)*$/.test(rest)) rest = `${/[-–,]/.test(rest) ? "pp." : "p."} ${rest}`;
  return { suffix: words(rest), comma: comma || LOCATOR.test(rest) };
}

function parseItem(src: string): CiteItem | null {
  const m = ITEM.exec(src);
  if (!m) return null;
  return { key: m[4].replace(/^\{|\}$/g, ""), prefix: words(m[1] + m[2]).trim(), suppress: m[3] === "-", ...suffixOf(m[5]) };
}

/** Another `@key` after the first one, with a comma or a space where a semicolon should be: `[@a, @b]`, `[@a, p. 3, and @b]`. */
const NEXT = new RegExp(`^(.*?@(?:${KEY})[^@]*?)(?:,\\s*|\\s+)((?:[^,@]*\\s)?-?@${KEY}.*)$`, "su");

function separate(part: string): string[] {
  const m = NEXT.exec(part);
  return m ? [m[1], ...separate(m[2])] : [part];
}

/** How a key is written after the `@`: in braces when its signs would end it early. */
export function writtenKey(key: string): string {
  return new RegExp(`^${KEY}$`, "u").test(key) ? key : `{${key}}`;
}

/** `[@a, p. 3; see @b]`; null when what is inside is not a citation (an address, say). */
export function parseBracket(raw: string): CiteGroup | null {
  const items: CiteItem[] = [];
  let before = "";
  for (const part of raw.slice(1, -1).split(";").flatMap(separate)) {
    const item = parseItem(part);
    if (item) {
      if (before) item.prefix = [before, item.prefix].filter(Boolean).join(" ");
      before = "";
      items.push(item);
    } else if (items.length) {
      const last = items[items.length - 1];
      last.suffix += `; ${words(part.trim())}`;
    } else before += `${words(part.trim())};`;
  }
  return items.length ? { raw, narrative: false, items } : null;
}

/** Calls `put` for each citation of a line and writes what it returns in its place. */
export function replaceCitations(line: string, put: (group: CiteGroup) => string): string {
  if (!line.includes("@")) return line;
  return line.replace(FIND, (raw: string, at: number) => {
    if (raw.startsWith("\\")) return raw;
    const before = line.slice(0, at);
    if (raw.startsWith("[")) {
      // A Markdown link keeps its label; a footnote mark or a link definition is not a citation.
      if (raw.endsWith(")") || raw.startsWith("[^") || (line[at + raw.length] === ":" && !before.trim())) return raw;
      const group = parseBracket(raw);
      return group ? put(group) : raw;
    }
    if (/[\p{L}\p{N}_.\\/@-]$/u.test(before)) return raw;
    const m = new RegExp(`^(-?)@(${KEY})(?: \\[([^\\]]*)\\])?$`, "u").exec(raw)!;
    // "@key [ ]" and the like: only what reads as a place in the work belongs to the citation.
    const place = m[3] === undefined ? null : suffixOf(m[3]);
    const belongs = place !== null && LOCATOR.test(place.suffix);
    const key = m[2].replace(/^\{|\}$/g, "");
    const item: CiteItem = { key, prefix: "", suffix: belongs ? place.suffix : "", comma: true, suppress: m[1] === "-" };
    const own = m[3] === undefined || belongs ? raw : `${m[1]}@${m[2]}`;
    return put({ raw: own, narrative: true, items: [item] }) + raw.slice(own.length);
  });
}

/**
 * Citations written over two lines are put on one, keeping the number of lines, so the line-by-line
 * reader finds them. The second line comes out empty only when the citation was all there was in both.
 */
export function joinSplitCitations(line: string, next: string): [string, string] | null {
  const open = /^(.*?)(\[[^[\]]*)$/.exec(line);
  const close = /^((?:\s*>)*\s*)([^[\]]*\])(.*)$/.exec(next);
  if (!open || !close || !next.trim() || !line.trim() || !`${open[2]}${close[2]}`.includes("@")) return null;
  const cite = `${open[2].trimEnd()} ${close[2]}`;
  if (!parseBracket(cite)) return null;
  // What touches the bracket (a full stop, a dash) stays with it.
  const [, touching, rest] = /^(\S*)([\s\S]*)$/.exec(close[3])!;
  const whole = cite + touching;
  if (rest.trim()) return [open[1] + whole, close[1] + rest.trimStart()];
  if (open[1].replace(/[\s>]/g, "")) return [open[1].trimEnd(), close[1] + whole];
  return [open[1] + whole, ""];
}
