// Turns the citations of a book, in reading order, into printed text and a bibliography.

import { apaEntry, apaNoDate, apaRange, headlineCase } from "./apa";
import type { CiteGroup, CiteItem } from "./cite-syntax";
import { isoEntry, isoNoDate } from "./iso690";
import { andWord, initials, italic, lawName, personKey, plain, toRuns, yearText, type CiteLang } from "./text";
import type { CitationStyle, Library, Marked, Name, Reference, Run } from "./types";
import { vancouverEntry } from "./vancouver";

export { parseBibtex } from "./bibtex";
export { parseCslJson } from "./csl-json";
export * from "./cite-syntax";
export * from "./types";
export type { CiteLang } from "./text";

export interface CiteOptions {
  style: CitationStyle;
  lang: CiteLang;
  /** Keys listed without being cited; "*" is all of them. */
  nocite?: string[];
}

export interface Entry {
  key: string;
  runs: Run[];
}

export interface Processed {
  /** The printed text of each group. */
  groups: Run[][];
  /** The bibliography, in its order. */
  entries: Entry[];
  /** Keys that are not in the library, with the group that cites them (-1 for `nocite`). */
  missing: { group: number; key: string }[];
}

const ARTICLES: Record<CiteLang, RegExp> = { en: /^(the|an?)\s+/i, es: /^(el|la|los|las|un|una|unos|unas)\s+/i };

/** Whoever opens the entry: the authors, or the editors of a work that has only editors. */
function heads(ref: Reference): { names: Name[]; cut: boolean } {
  if (ref.authors.length || ref.kind === "chapter" || ref.kind === "law") return { names: ref.authors, cut: !!ref.authorsCut };
  return { names: ref.editors, cut: !!ref.editorsCut };
}

/** Authors, then year (none first, words such as "in press" last), then date and title. */
export function compareRefs(lang: CiteLang): (a: Reference, b: Reference) => number {
  const collator = new Intl.Collator(lang, { sensitivity: "accent", ignorePunctuation: true, numeric: true });
  const title = (r: Reference) => plain(r.title).replace(/^[«"“'‘¿¡]+/, "").replace(ARTICLES[lang], "");
  const list = (r: Reference): string[] => {
    const { names } = heads(r);
    return names.length ? names.flatMap((n) => [n.family, n.literal ? "" : initials(n.given).join(" ")]) : [title(r)];
  };
  const lists = new Map<Reference, string[]>();
  const words = (r: Reference) => {
    const known = lists.get(r) ?? list(r);
    lists.set(r, known);
    return known;
  };
  const year = (r: Reference) => (!r.issued ? -Infinity : r.issued.year || Infinity);
  return (a, b) => {
    const [x, y] = [words(a), words(b)];
    for (let k = 0; k < Math.min(x.length, y.length); k++) {
      const c = collator.compare(x[k], y[k]);
      if (c) return c;
    }
    if (x.length !== y.length) return x.length - y.length;
    if (year(a) !== year(b)) return year(a) < year(b) ? -1 : 1;
    return (a.issued?.month ?? 0) - (b.issued?.month ?? 0) || (a.issued?.day ?? 0) - (b.issued?.day ?? 0) || collator.compare(title(a), title(b));
  };
}

const peopleKeys = new WeakMap<Reference, string[]>();
/** `personKey` of whoever opens the entry, worked out once per work. */
function keysOf(ref: Reference): string[] {
  let keys = peopleKeys.get(ref);
  if (!keys) peopleKeys.set(ref, (keys = heads(ref).names.map(personKey)));
  return keys;
}
const identity = (ref: Reference): string => (keysOf(ref).length ? keysOf(ref).join(";") + (heads(ref).cut ? ";…" : "") : `title:${plain(ref.title).toLowerCase()}`);
const yearKey = (ref: Reference): string => (ref.issued ? yearText(ref.issued, "en") : "");

/** a, b… z, aa… for works that share author and year; `sorted` is in bibliography order. */
function yearLetters(sorted: Reference[]): Map<string, string> {
  const letters = new Map<string, string>();
  const groups = new Map<string, Reference[]>();
  for (const r of sorted) {
    if (r.kind === "law") continue;
    const id = `${identity(r)}|${yearKey(r)}`;
    const same = groups.get(id);
    if (same) same.push(r);
    else groups.set(id, [r]);
  }
  for (const g of groups.values()) {
    if (g.length > 1) g.forEach((r, k) => letters.set(r.key, (k >= 26 ? String.fromCharCode(96 + Math.floor(k / 26)) : "") + String.fromCharCode(97 + (k % 26))));
  }
  return letters;
}

/** How each work is named in the text: how many of its authors, and whose initials. */
class Namer {
  private readonly count = new Map<string, number>();
  private readonly withInitials = new Set<string>();

  /** `most`: the longest list of authors that is written whole. */
  constructor(refs: Reference[], private readonly most: number, private readonly lang: CiteLang, private readonly amp: boolean) {
    const people = new Map<string, Set<string>>();
    for (const r of refs) {
      const first = heads(r).names[0];
      if (!first || first.literal) continue;
      const family = first.family.toLowerCase();
      people.set(family, (people.get(family) ?? new Set()).add(personKey(first)));
    }
    for (const [family, who] of people) if (who.size > 1) this.withInitials.add(family);

    // Only works of the same first author and year can be taken for one another.
    const near = new Map<string, Reference[]>();
    const nearKey = (r: Reference) => `${keysOf(r)[0]}|${yearKey(r)}`;
    const long = refs.filter((r) => heads(r).names.length > most || (heads(r).cut && heads(r).names.length > 0));
    for (const r of long) {
      const list = near.get(nearKey(r));
      if (list) list.push(r);
      else near.set(nearKey(r), [r]);
    }
    for (const r of long) {
      const mine = keysOf(r);
      const id = identity(r);
      let n = 1;
      for (const other of near.get(nearKey(r))!) {
        const theirs = keysOf(other);
        let equal = 0;
        while (equal < mine.length && equal < theirs.length && mine[equal] === theirs[equal]) equal++;
        // The same people altogether: a and b tell those works apart.
        if (equal >= n && identity(other) !== id) n = equal + 1;
      }
      // "et al." stands for more than one person.
      this.count.set(r.key, n >= mine.length - 1 && n > 1 ? mine.length : n);
    }
  }

  names(ref: Reference, inParens: boolean): Marked {
    const { names, cut } = heads(ref);
    const shown = this.count.get(ref.key) ?? names.length;
    const list = names.slice(0, shown).map((n, k) => (k === 0 && !n.literal && this.withInitials.has(n.family.toLowerCase()) ? `${initials(n.given).join(" ")} ${n.family}` : n.family));
    if (shown < names.length || cut) return `${list.join(", ")}${list.length > 1 ? "," : ""} et al.`;
    if (list.length < 2) return list[0] ?? "";
    const last = list[list.length - 1];
    const and = this.amp && inParens && this.lang === "en" ? "&" : andWord(this.lang, last);
    return `${list.slice(0, -1).join(", ")}${list.length > 2 && this.lang === "en" && this.amp ? "," : ""} ${and} ${last}`;
  }
}

const standsAlone = (ref: Reference) => ref.kind !== "article" && ref.kind !== "chapter";

/** The title in the author's place, short: its short form, or what comes before the colon. */
function shortTitle(ref: Reference): Marked {
  return ref.shortTitle ?? ref.title.split(/:\s/)[0].replace(/[.\s]+$/, "");
}

export function processCitations(groups: CiteGroup[], library: Library, options: CiteOptions): Processed {
  const { style, lang } = options;
  const missing: Processed["missing"] = [];
  const cited = new Map<string, Reference>();
  groups.forEach((g, group) => {
    for (const { key } of g.items) {
      const ref = library.refs.get(key);
      if (ref) cited.set(key, ref);
      else missing.push({ group, key });
    }
  });
  for (const key of options.nocite ?? []) {
    if (key === "*") for (const [k, r] of library.refs) cited.set(k, cited.get(k) ?? r);
    else {
      const ref = library.refs.get(key);
      if (ref) cited.set(key, ref);
      else missing.push({ group: -1, key });
    }
  }

  const compare = compareRefs(lang);
  const numbered = style === "vancouver";
  const refs = numbered ? [...cited.values()] : [...cited.values()].sort(compare);
  const place = new Map(refs.map((r, k) => [r.key, k + 1]));
  const letters = numbered ? new Map<string, string>() : yearLetters(refs);
  const letter = (r: Reference) => letters.get(r.key) ?? "";
  const namer = new Namer(refs, style === "iso690" ? 3 : 2, lang, style === "apa");

  const entries = refs.map((r, k): Entry => {
    if (numbered) return { key: r.key, runs: [{ text: `${k + 1}. ` }, ...toRuns(vancouverEntry(r, lang))] };
    return { key: r.key, runs: toRuns(style === "apa" ? apaEntry(r, letter(r), lang) : isoEntry(r, letter(r), lang)) };
  });

  const year = (r: Reference): string => {
    if (!r.issued) return (style === "apa" ? apaNoDate(lang) : isoNoDate(lang)) + (letter(r) && `-${letter(r)}`);
    const own = yearText(r.issued, lang) + (letter(r) && (r.issued.year ? letter(r) : `-${letter(r)}`));
    if (style !== "apa") return own;
    return apaRange(r.original?.year ? `${yearText(r.original, lang)}/${own}` : own, lang);
  };
  /** Author (or title) for the text; `comma` when a comma follows inside the closing quotation mark. */
  const who = (r: Reference, inParens: boolean, comma = ""): Marked => {
    if (r.kind === "law") return lawName(r) + comma;
    const names = namer.names(r, inParens);
    if (names) return names + comma;
    const short = shortTitle(r) || (lang === "es" ? "Sin título" : "Untitled");
    if (style !== "apa") return (standsAlone(r) ? italic(short) : short) + comma;
    const title = lang === "en" ? headlineCase(short) : short;
    if (standsAlone(r)) return italic(title) + comma;
    return lang === "en" ? `“${title}${comma}”` : `«${title}»${comma}`;
  };
  const after = (item: CiteItem): Marked => {
    if (!item.suffix) return "";
    const words = style === "apa" && lang === "en" ? item.suffix.replace(/(\d)-(?=\d)/g, "$1–") : item.suffix;
    return `${item.comma ? "," : ""} ${words}`;
  };
  const lost = (g: CiteGroup): Run[] => {
    if (g.narrative) return [{ text: g.raw }];
    const text = g.items.map((i) => `${i.prefix && `${i.prefix} `}${i.suppress ? "-" : ""}@${i.key}?${after(i)}`).join("; ");
    return toRuns(`[${text}]`);
  };

  const authorYear = (g: CiteGroup): Run[] => {
    const gap = style === "apa" ? "," : "";
    if (g.narrative) {
      const item = g.items[0];
      const r = cited.get(item.key)!;
      const names = item.suppress ? [] : [...toRuns(who(r, false), r.key), { text: " " }];
      return [...names, { text: "(" }, ...toRuns(year(r), r.key), ...toRuns(after(item)), { text: ")" }];
    }
    let items = g.items;
    // APA orders a group as the bibliography does, unless the writer's words lead it.
    if (style === "apa" && items.every((i) => !i.prefix && cited.has(i.key))) items = [...items].sort((a, b) => place.get(a.key)! - place.get(b.key)!);
    const out: Run[] = [{ text: "(" }];
    items.forEach((item, k) => {
      const r = cited.get(item.key);
      const before = k > 0 ? items[k - 1] : undefined;
      const last = before && cited.get(before.key);
      // Smith, 2009, 2011: the author is written once.
      const joined = r && last && before && !before.suffix && !item.suffix && !item.prefix && !item.suppress && !before.suppress && identity(r) === identity(last) && r.kind !== "law";
      if (k > 0) out.push({ text: joined ? ", " : "; " });
      if (item.prefix) out.push(...toRuns(`${item.prefix} `));
      if (!r) out.push({ text: `${item.suppress ? "-" : ""}@${item.key}?` });
      else out.push(...toRuns(item.suppress || joined ? year(r) : `${who(r, true, gap)} ${year(r)}`, r.key));
      out.push(...toRuns(after(item)));
    });
    return [...out, { text: ")" }];
  };

  const byNumber = (g: CiteGroup): Run[] => {
    const number = (key: string): Run => ({ text: String(place.get(key)), key });
    if (g.narrative) {
      const item = g.items[0];
      const r = cited.get(item.key)!;
      return [...(item.suppress ? [] : [...toRuns(who(r, false), r.key), { text: " " }]), { text: "(" }, number(item.key), ...toRuns(after(item)), { text: ")" }];
    }
    const out: Run[] = [{ text: "(" }];
    if (g.items.every((i) => !i.prefix && !i.suffix && cited.has(i.key))) {
      const keys = [...new Set(g.items.map((i) => i.key))].sort((a, b) => place.get(a)! - place.get(b)!);
      for (let k = 0; k < keys.length; k++) {
        let end = k;
        while (end + 1 < keys.length && place.get(keys[end + 1])! === place.get(keys[end])! + 1) end++;
        if (k > 0) out.push({ text: "," });
        out.push(number(keys[k]));
        if (end > k + 1) out.push({ text: "-" }, number(keys[end]));
        else if (end > k) out.push({ text: "," }, number(keys[end]));
        k = end;
      }
    } else {
      g.items.forEach((item, k) => {
        if (k > 0) out.push({ text: "; " });
        if (item.prefix) out.push(...toRuns(`${item.prefix} `));
        out.push(cited.has(item.key) ? number(item.key) : { text: `@${item.key}?` }, ...toRuns(after(item)));
      });
    }
    return [...out, { text: ")" }];
  };

  return {
    groups: groups.map((g) => (g.items.some((i) => cited.has(i.key)) ? (numbered ? byNumber(g) : authorYear(g)) : lost(g))),
    entries,
    missing,
  };
}
