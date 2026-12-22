// APA, 7th edition.

import type { Marked, Name, Reference } from "./types";
import { andWord, dayAndMonth, doiUrl, editionText, initials, isFirstEdition, italic, hasArticleNumber, pageLabel, plain, same, stop, yearText, type CiteLang } from "./text";

const WORDS = {
  en: { noDate: "n.d.", ed: "Ed.", eds: "Eds.", trans: "Trans.", in: "In", vol: "Vol.", number: "No.", report: "Report", publication: "Publication", article: "Article", phd: "Doctoral dissertation", master: "Master’s thesis", untitled: "Untitled" },
  es: { noDate: "s. f.", ed: "Ed.", eds: "Eds.", trans: "Trad.", in: "En", vol: "Vol.", number: "n.º", report: "Informe", publication: "Publicación", article: "Artículo", phd: "Tesis doctoral", master: "Tesis de maestría", untitled: "Sin título" },
};

export const apaNoDate = (lang: CiteLang): string => WORDS[lang].noDate;

/** English sets ranges with an en dash; Spanish keeps the hyphen. */
export const apaRange = (s: string, lang: CiteLang): string => (lang === "en" ? s.replace(/([\p{L}\d])-(?=[\p{L}\d])/gu, "$1–") : s);

/** "Smith, J. R., Jr." for the list, "J. R. Smith" inside an entry. */
function person(n: Name, inverted: boolean): string {
  if (n.literal || !n.given) return n.family;
  const first = initials(n.given).join(" ");
  if (!inverted) return `${first} ${n.family}${n.suffix ? `, ${n.suffix}` : ""}`;
  return `${n.family}, ${first}${n.suffix ? `, ${n.suffix}` : ""}`;
}

function people(list: Name[], lang: CiteLang, inverted: boolean, cut = false): string {
  const all = list.map((n) => person(n, inverted));
  if (cut) return `${all.join(", ")}${all.length > 1 ? "," : ""} et al.`;
  // Up to twenty names are printed; past that, the first nineteen, dots and the last one.
  if (all.length > 20) return `${all.slice(0, 19).join(", ")}, ${lang === "en" ? ". . ." : "…"} ${all[all.length - 1]}`;
  if (all.length < 2) return all[0] ?? "";
  const last = all[all.length - 1];
  const rest = all.slice(0, -1).join(", ");
  if (lang === "es") return `${rest} ${andWord("es", last)} ${last}`;
  return `${rest}${inverted || all.length > 2 ? "," : ""} & ${last}`;
}

function date(ref: Reference, letter: string, lang: CiteLang): string {
  const d = ref.issued;
  if (!d) return `${WORDS[lang].noDate}${letter ? `-${letter}` : ""}`;
  const year = apaRange(yearText(d, lang), lang) + (d.year ? letter : letter && `-${letter}`);
  // Journals go by volume; only what is dated by the day shows its day.
  const byDay = d.year && !(ref.kind === "article" && ref.volume) && ["article", "webpage", "document", "law", "report"].includes(ref.kind);
  const day = byDay ? dayAndMonth(d, lang) : "";
  return day ? `${year}, ${day}` : year;
}

const numbered = (label: string, number: string, lang: CiteLang) => (/^\d/.test(number) ? `${label} ${WORDS[lang].number} ${number}` : number);

export function apaEntry(ref: Reference, letter: string, lang: CiteLang): Marked {
  const w = WORDS[lang];
  const when = `(${date(ref, letter, lang)}).`;
  const link = doiUrl(ref) ?? ref.url;
  const title = ref.title || `[${w.untitled}]`;
  if (ref.kind === "law") return law(ref, title, when, link, lang);

  const isPart = ref.kind === "article" || ref.kind === "chapter";
  const byEditors = ref.authors.length === 0 && ref.kind !== "chapter" && ref.editors.length > 0;
  let author = people(byEditors ? ref.editors : ref.authors, lang, true, byEditors ? ref.editorsCut : ref.authorsCut);
  if (byEditors) author += ` (${ref.editors.length > 1 || ref.editorsCut ? w.eds : w.ed})`;

  // What goes in brackets of either shape right after the title.
  const round: string[] = [];
  if (!isPart) {
    const roles: string[] = [];
    if (ref.translators.length || (ref.authors.length && ref.editors.length)) {
      if (ref.authors.length && ref.editors.length) roles.push(`${people(ref.editors, lang, false, ref.editorsCut)}, ${ref.editors.length > 1 ? w.eds : w.ed}`);
      if (ref.translators.length) roles.push(`${people(ref.translators, lang, false)}, ${w.trans}`);
    }
    const details: string[] = [];
    if (ref.edition && !isFirstEdition(ref.edition)) details.push(editionText(ref.edition, lang));
    if (ref.volume) details.push(`${w.vol} ${ref.volume}`);
    if (details.length) roles.push(details.join(", "));
    if (roles.length) round.push(roles.join("; "));
    if (ref.number) {
      if (ref.kind === "thesis") round.push(numbered(w.publication, ref.number, lang));
      else if (ref.kind === "report") round.push(numbered(ref.genre ?? w.report, ref.number, lang));
      else if (ref.kind === "document") round.push(ref.number);
    }
  }
  let square = "";
  let publisher = ref.publisher;
  if (ref.kind === "thesis") {
    const level = ref.genre ?? (ref.degree === "master" ? w.master : w.phd);
    if (/^(unpublished|.*\b(no publicad|inédit))/i.test(level)) square = level;
    else {
      square = [level, publisher].filter(Boolean).join(", ");
      publisher = ref.archive;
    }
  } else if (ref.genre && !(ref.kind === "report" && ref.number)) square = ref.genre;

  let head = isPart || ref.title === "" ? title : italic(title);
  for (const r of round) head += ` (${r})`;
  if (square) head += ` [${square}]`;

  const out: string[] = author ? [stop(author), when, stop(head)] : [stop(head), when];
  if (ref.kind === "article") out.push(stop(periodical(ref, lang)));
  else if (ref.kind === "chapter") out.push(stop(inBook(ref, lang)));
  else {
    // A website or publisher named like the author is not said twice.
    const names = [ref.kind === "book" ? undefined : ref.container, publisher].filter((n): n is string => !!n);
    const kept = names.filter((n, k) => !same(plain(n), author.replace(/\.$/, "")) && !names.slice(0, k).some((m) => same(m, n)));
    if (kept.length) out.push(stop(kept.join("; ")));
  }
  if (ref.kind === "chapter" && publisher && !same(publisher, author)) out.push(stop(publisher));
  if (ref.original) {
    const year = apaRange(yearText(ref.original, lang), lang);
    out.push(lang === "en" ? `(Original work published ${year})` : `(Original publicado en ${year}).`);
  }
  if (link) out.push(retrieved(ref, link, lang));
  return out.filter(Boolean).join(" ");
}

/** The date of the visit only matters for a page that has no date of its own. */
function retrieved(ref: Reference, link: string, lang: CiteLang): string {
  if (ref.issued || !ref.accessed?.year || ref.doi) return link;
  const d = ref.accessed;
  if (lang === "en") return `Retrieved ${dayAndMonth(d, lang) ? `${dayAndMonth(d, lang)}, ` : ""}${d.year}, from ${link}`;
  return `Consultado el ${dayAndMonth(d, lang) ? `${dayAndMonth(d, lang)} de ` : ""}${d.year}. ${link}`;
}

function periodical(ref: Reference, lang: CiteLang): Marked {
  const name = italic([ref.container, ref.volume && apaRange(ref.volume, lang)].filter(Boolean).join(", "));
  const issue = ref.issue ? `(${apaRange(ref.issue, lang)})` : "";
  const place = `${name}${ref.volume ? issue : issue && ` ${issue}`}`;
  const pages = ref.pages && (hasArticleNumber(ref) ? `${WORDS[lang].article} ${ref.pages}` : apaRange(ref.pages, lang));
  return [place, pages].filter(Boolean).join(", ");
}

function inBook(ref: Reference, lang: CiteLang): Marked {
  const w = WORDS[lang];
  const editors = ref.editors.length ? `${people(ref.editors, lang, false, ref.editorsCut)} (${ref.editors.length > 1 || ref.editorsCut ? w.eds : w.ed}), ` : "";
  const details = [
    ref.edition && !isFirstEdition(ref.edition) && editionText(ref.edition, lang),
    ref.volume && `${w.vol} ${ref.volume}`,
    ref.pages && `${pageLabel(ref.pages)} ${apaRange(ref.pages, lang)}`,
  ].filter(Boolean);
  return `${w.in} ${editors}${italic(ref.container ?? "")}${details.length ? ` (${details.join(", ")})` : ""}`;
}

function law(ref: Reference, title: Marked, when: string, link: string | undefined, lang: CiteLang): Marked {
  // United States statutes: Name, Publ. L. No. 111-148, 124 Stat. 119 (2010).
  if (ref.number && ref.container && /stat\.?$/i.test(ref.container)) {
    const source = [ref.volume, ref.container, ref.pages].filter(Boolean).join(" ");
    return [`${title}, ${ref.number}, ${source} (${ref.issued ? yearText(ref.issued, lang) : WORDS[lang].noDate}).`, link].filter(Boolean).join(" ");
  }
  const author = people(ref.authors, lang, true);
  const number = ref.number ?? ref.issue;
  const source = [ref.container && italic(ref.container), number && (/^\d/.test(number) ? `${lang === "es" ? "n.º" : "No."} ${number}` : number), ref.pages && `${pageLabel(ref.pages)} ${apaRange(ref.pages, lang)}`].filter(Boolean).join(", ");
  return [...(author ? [stop(author), when, stop(title)] : [stop(title), when]), stop(source), link].filter(Boolean).join(" ");
}

/** Short words that stay small inside an English title. */
const SMALL = /^(a|an|and|as|at|but|by|for|if|in|nor|of|off|on|or|per|so|the|to|up|via|vs|yet)$/i;

/** Capitals on the main words, for an English title named inside the text. */
export function headlineCase(title: string): string {
  return title.replace(/<[^>]*>|(^|[:?!.—]\s*|)([\p{L}\p{N}][\p{L}\p{N}'’]*)/gu, (all, before: string | undefined, w: string | undefined, at: number) => (w === undefined ? all : at === 0 || before || !SMALL.test(w) ? (before ?? "") + w[0].toUpperCase() + w.slice(1) : all));
}
