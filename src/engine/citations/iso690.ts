// ISO 690, author and date.

import type { Marked, Name, Reference } from "./types";
import { andWord, doiUrl, editionText, hasArticleNumber, isFirstEdition, italic, pageLabel, plainDate, sentences, stop, yearText, type CiteLang } from "./text";

const WORDS = {
  en: { noDate: "no date", in: "In", online: "online", vol: "vol.", number: "no.", viewed: "viewed", from: "Available from:", phd: "PhD thesis", master: "Master’s thesis", report: "Report no.", editedBy: "Edited by", translatedBy: "Translated by", untitled: "Untitled" },
  es: { noDate: "sin fecha", in: "En", online: "en línea", vol: "vol.", number: "núm.", viewed: "consulta:", from: "Disponible en:", phd: "Tesis doctoral", master: "Tesis de maestría", report: "Informe núm.", editedBy: "Edición de", translatedBy: "Traducción de", untitled: "Sin título" },
};

export const isoNoDate = (lang: CiteLang): string => WORDS[lang].noDate;

const person = (n: Name): string => [n.family.toUpperCase(), n.literal ? "" : n.given, n.suffix].filter(Boolean).join(", ");
const natural = (n: Name): string => [n.literal ? "" : n.given, n.family, n.suffix].filter(Boolean).join(" ");

function join(all: string[], lang: CiteLang, cut = false): string {
  if (cut) return `${all.join(", ")} et al.`;
  if (all.length < 2) return all[0] ?? "";
  const last = all[all.length - 1];
  return `${all.slice(0, -1).join(", ")} ${andWord(lang, last)} ${last}`;
}

/** English: "TURNER, J.R., ed."; Spanish: "TURNER, J.R. (ed.)". */
function editorList(ref: Reference, lang: CiteLang): string {
  const label = ref.editors.length > 1 || ref.editorsCut ? "eds." : "ed.";
  const list = join(ref.editors.map(person), lang, ref.editorsCut);
  return lang === "es" ? `${list} (${label})` : `${list}, ${label}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function isoEntry(ref: Reference, letter: string, lang: CiteLang): Marked {
  const w = WORDS[lang];
  const link = doiUrl(ref) ?? ref.url;
  const title = ref.title || `[${w.untitled}]`;
  const online = link ? ` [${w.online}]` : "";
  const viewed = link && ref.accessed?.year ? ` [${w.viewed} ${plainDate(ref.accessed, lang)}]` : "";
  const isbn = ref.isbn && `ISBN ${ref.isbn}`;
  const available = link && `${w.from} ${link}`;
  const tail = (...parts: (string | undefined | false)[]) => [sentences(...parts), available].filter(Boolean).join(" ");

  if (ref.kind === "law") {
    const day = ref.issued && plainDate(ref.issued, lang);
    const longDay = lang === "es" && day ? day.replace(/^(\d+) (\p{L}+) /u, "$1 de $2 de ") : day;
    const number = ref.number ?? ref.issue;
    const source = [ref.container && italic(ref.container), longDay, ref.volume && `${w.vol} ${ref.volume}`, number && (/^\d/.test(number) ? `${w.number} ${number}` : number), ref.pages && `${pageLabel(ref.pages)} ${ref.pages}`];
    return tail(title + (ref.container ? "" : online), source.filter(Boolean).join(", ") + viewed);
  }

  const year = ref.issued ? yearText(ref.issued, lang) + letter : `[${w.noDate}${letter && `-${letter}`}]`;
  const byEditors = ref.authors.length === 0 && ref.kind !== "chapter" && ref.editors.length > 0;
  const author = byEditors ? editorList(ref, lang) : join(ref.authors.map(person), lang, ref.authorsCut);
  const isPart = ref.kind === "article" || ref.kind === "chapter";
  const mark = ref.genre && ref.kind !== "thesis" && ref.kind !== "report" ? ` [${ref.genre}]` : "";
  const own = isPart ? `${title}${mark}` : `${ref.title ? italic(title) : title}${mark}${online}`;
  // With nobody to name, the title opens the entry and the year follows it.
  const head = author ? [`${author}, ${year}.`, stop(own)] : [stop(own), `${year}.`];
  const edition = ref.edition && !isFirstEdition(ref.edition) && editionText(ref.edition, lang);
  const imprint = [ref.place, ref.publisher].filter(Boolean).join(": ");
  const pages = ref.pages && `${hasArticleNumber(ref) ? "art." : pageLabel(ref.pages)} ${ref.pages}`;
  const number = ref.number && (/^\d/.test(ref.number) ? `${w.report} ${ref.number}` : ref.number);
  // The day and month of what is dated by the day; the year is already beside the author.
  const day = ref.issued && (ref.issued.day || (ref.issued.month && !ref.volume)) ? plainDate(ref.issued, lang, false) : "";
  const roles = (withEditors: boolean) => [
    withEditors && ref.editors.length > 0 && `${w.editedBy} ${join(ref.editors.map(natural), lang)}`,
    ref.translators.length > 0 && `${w.translatedBy} ${join(ref.translators.map(natural), lang)}`,
  ];
  let body: string;
  switch (ref.kind) {
    case "article": {
      const where = [ref.volume ? "" : day, ref.volume && `${w.vol} ${ref.volume}`, ref.issue && `${w.number} ${ref.issue}`, pages].filter(Boolean).join(", ");
      body = tail(italic(ref.container ?? "") + online + (where ? "" : viewed), where && capital(where) + viewed);
      break;
    }
    case "chapter": {
      const editors = ref.editors.length ? `${editorList(ref, lang)} ` : "";
      const source = `${w.in}: ${lang === "es" && editors ? editors.replace(/\) $/, "). ") : editors}${italic(ref.container ?? "")}${online}`;
      body = tail(source, edition, ref.volume && capital(`${w.vol} ${ref.volume}`), ...roles(false), [imprint, pages].filter(Boolean).join(", ") + viewed, isbn);
      break;
    }
    case "thesis": {
      const level = ref.genre ?? (ref.degree === "master" ? w.master : w.phd);
      const school = [ref.publisher, ref.place].filter(Boolean).join(", ");
      body = lang === "es" ? tail(level, school + viewed) : tail([level, school].filter(Boolean).join(", ") + viewed);
      break;
    }
    case "webpage":
      body = tail([ref.container, ref.publisher].filter((p, k, all) => p && all.indexOf(p) === k).join(". ") + (day ? "" : viewed), day && day + viewed);
      break;
    default:
      body = tail(edition, ref.volume && capital(`${w.vol} ${ref.volume}`), ...roles(!byEditors), imprint + viewed, ref.kind === "report" || ref.kind === "document" ? number : undefined, isbn);
  }
  // An entry with no publisher leaves the date of the visit loose (two spaces): join it to what comes before.
  return [...head, body].join(" ").replace(/(\bed)?\. {2}\[/, (_m, ed?: string) => (ed ? "ed. [" : " [")).replace(/\s+/g, " ").trim();
}
