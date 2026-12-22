// Small text tools the three styles share.

import type { Marked, Name, PartialDate, Reference, Run } from "./types";

/** The styles write their own words ("and", "n.d.", "In") in these languages. */
export type CiteLang = "en" | "es";

const MONTHS: Record<CiteLang, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  es: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
};

export const monthName = (d: PartialDate, lang: CiteLang): string => (d.month ? MONTHS[lang][d.month - 1] : "");

/** "16 de octubre", "December 8"; empty when only the year is known. */
export function dayAndMonth(d: PartialDate, lang: CiteLang): string {
  const month = monthName(d, lang);
  if (!month || !d.day) return month;
  return lang === "es" ? `${d.day} de ${month}` : `${month} ${d.day}`;
}

/** "14 July 2014", "22 abril 2024". */
export function plainDate(d: PartialDate, lang: CiteLang, year = true): string {
  if (!d.year) return d.text ?? "";
  return [d.day && d.month ? String(d.day) : "", monthName(d, lang), year ? String(d.year) : ""].filter(Boolean).join(" ");
}

/** The year alone, "2012-2014" for a range, the words of a date that has no year. */
export function yearText(d: PartialDate, lang: CiteLang): string {
  if (!d.year) return d.text ?? "";
  const circa = d.circa ? (lang === "es" ? "c. " : "ca. ") : "";
  return `${circa}${d.year}${d.endYear ? `-${d.endYear}` : ""}`;
}

/** Text without the tags. */
export const plain = (s: Marked): string => s.replace(/<\/?(i|sup|sub)>/g, "");

/** Ends in a full stop, unless its own last sign already closes the sentence. */
export function stop(s: Marked): Marked {
  return !s || /[.?!…]["”’»]?(<\/i>)?$/.test(s) ? s : `${s}.`;
}

/** Italic, turning what was already italic back to roman, as print does. */
export function italic(s: Marked): Marked {
  if (!s) return "";
  return `<i>${s.replace(/<(\/?)i>/g, (_m, close: string) => (close ? "<i>" : "</i>"))}</i>`.replace(/<i><\/i>/g, "");
}

export const sentences = (...parts: (string | undefined | false)[]): Marked => parts.filter((p): p is string => !!p).map(stop).join(" ");

export const same = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Spanish "y", or "e" before the sound of an i: "Pérez e Ibáñez", but "agua y hielo". */
export function andWord(lang: CiteLang, next: string): string {
  if (lang === "en") return "and";
  return /^h?[ií](?![aeouáéó])/i.test(next) || /^y[^aeiouáéíóú]/i.test(next) ? "e" : "y";
}

/** The initials of given names, one item per name: "Jean-Paul Marie" → ["J.-P.", "M."]. */
export function initials(given: string): string[] {
  return given
    .replace(/\.(?=\S)/g, ". ")
    .replace(/\s+-/g, "-")
    // "LJ", as PubMed writes "L. J."
    .replace(/(^|\s)(\p{Lu}{2,3})(?=\s|$)/gu, (_m, gap: string, caps: string) => gap + [...caps].join(" "))
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .map((word) =>
      word
        .split("-")
        .filter(Boolean)
        .map((part) => (/^\p{L}/u.test(part) ? `${[...part][0].toUpperCase()}.` : part))
        .join("-"),
    );
}

const ORDINALS = ["th", "st", "nd", "rd"];

/** "2" → "2nd ed." / "2.ª ed."; words are kept: "Edición del tricentenario". */
export function editionText(edition: string, lang: CiteLang): string {
  const e = edition.trim();
  const n = /^(\d+)\s*(st|nd|rd|th|\.?[ªaº]\.?|\.)?\s*(ed(ition|ición|\.)?)?\.?$/i.exec(e);
  if (n) {
    if (lang === "es") return `${n[1]}.ª ed.`;
    const v = Number(n[1]);
    const teen = v % 100 >= 11 && v % 100 <= 13;
    return `${n[1]}${teen ? "th" : (ORDINALS[v % 10] ?? "th")} ed.`;
  }
  return /\bed(\.|ici|iti|$)/i.test(e) ? e : `${e} ed.`;
}

/** A first edition is never printed. */
export const isFirstEdition = (edition: string): boolean => /^(1|1st|1\.?[ªa]|first|primera)(\s*ed.*)?$/i.test(edition.trim());

/** "p. 5" or "pp. 5-9". */
/** Journals without pages number their articles: e124, 645112. */
export const hasArticleNumber = (r: Reference): boolean => r.kind === "article" && !!r.pages && (!!r.articleNumber || /^(?:[a-z]{1,2}\d{2,}|\d{5,})$/i.test(r.pages));

export const pageLabel = (pages: string): string => (/[-–,;]/.test(pages) ? "pp." : "p.");

export const doiUrl = (ref: Reference): string | undefined => (ref.doi ? `https://doi.org/${ref.doi}` : undefined);

/** Two people with the same surname are told apart by this. */
export const personKey = (n: Name): string => `${n.family}|${n.literal ? "" : initials(n.given).join("")}`.toLowerCase();

/** The short form of a law: "Ley 84 de 1873. Código civil…" → "Ley 84" (its year goes beside it). */
export function lawName(ref: Reference): string {
  const name = plain(ref.shortTitle ?? ref.title.split(/[,.](?=\s|$)/)[0]).trim();
  const year = ref.issued?.year;
  return year ? name.replace(new RegExp(`\\s+(?:de|of)\\s+${year}$`), "") : name;
}

/** Tags → runs; web addresses and DOIs become links. */
export function toRuns(marked: Marked, key?: string): Run[] {
  const runs: Run[] = [];
  const on = { i: 0, sup: 0, sub: 0 };
  const push = (text: string, href?: string) => {
    if (!text) return;
    const run: Run = { text };
    if (on.i > 0) run.italic = true;
    if (on.sup > 0) run.sup = true;
    if (on.sub > 0) run.sub = true;
    if (href) run.href = href;
    if (key) run.key = key;
    runs.push(run);
  };
  for (const part of marked.split(/(<\/?(?:i|sup|sub)>)/)) {
    const tag = /^<(\/?)(i|sup|sub)>$/.exec(part);
    if (tag) {
      on[tag[2] as "i"] += tag[1] ? -1 : 1;
      continue;
    }
    // "doi: 10.…" (Vancouver) links from the number on.
    for (const bit of part.split(/(https?:\/\/[^\s<>]+|\bdoi: 10\.\S+)/)) {
      if (/^https?:\/\//.test(bit)) push(bit, bit);
      else if (/^doi: 10\.\S+$/.test(bit)) {
        push("doi: ");
        push(bit.slice(5), `https://doi.org/${bit.slice(5)}`);
      } else push(bit);
    }
  }
  return runs;
}
