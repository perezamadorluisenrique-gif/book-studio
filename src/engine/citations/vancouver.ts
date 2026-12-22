// Vancouver, after the samples of the United States National Library of Medicine.

import type { Marked, Name, PartialDate, Reference } from "./types";
import { doiUrl, editionText, initials, isFirstEdition, plain, sentences, stop, type CiteLang } from "./text";

const WORDS = {
  en: { in: "In", editor: "editor", editors: "editors", translator: "translator", translators: "translators", cited: "cited", from: "Available from:", phd: "dissertation", master: "master’s thesis", report: "Report No.:", vol: "Vol.", noDate: "date unknown", untitled: "Untitled" },
  es: { in: "En", editor: "editor", editors: "editores", translator: "traductor", translators: "traductores", cited: "citado", from: "Disponible en:", phd: "tesis doctoral", master: "tesis de maestría", report: "Informe n.º:", vol: "Vol.", noDate: "fecha desconocida", untitled: "Sin título" },
};
const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  es: ["en.", "febr.", "mzo.", "abr.", "my.", "jun.", "jul.", "ag.", "sept.", "oct.", "nov.", "dic."],
};

export function vancouverName(n: Name): string {
  if (n.literal || !n.given) return n.family;
  const letters = initials(n.given).join("").replace(/[.\s-]/g, "").slice(0, 2);
  const suffix = n.suffix?.replace(/\./g, "").replace(/^III$/, "3rd").replace(/^II$/, "2nd");
  return [n.family, letters, suffix].filter(Boolean).join(" ");
}

function people(list: Name[], cut = false): string {
  const shown = list.slice(0, 6).map(vancouverName).join(", ");
  return cut || list.length > 6 ? `${shown}, et al` : shown;
}

function day(d: PartialDate | undefined, lang: CiteLang, yearOnly = false): string {
  if (!d) return `[${WORDS[lang].noDate}]`;
  if (!d.year) return d.text ?? "";
  if (yearOnly || !d.month) return `${d.year}${d.endYear ? `-${d.endYear}` : ""}`;
  return [d.year, MONTHS[lang][d.month - 1], d.day].filter(Boolean).join(" ");
}

/** "284-287" → "284-7"; anything that is not two plain numbers stays. */
export function shortPages(pages: string): string {
  return pages.replace(/(\d+)-(\d+)/g, (all, a: string, b: string) => {
    if (a.length !== b.length || Number(b) <= Number(a)) return all;
    let k = 0;
    while (k < a.length - 1 && a[k] === b[k]) k++;
    return `${a}-${b.slice(k)}`;
  });
}

export function vancouverEntry(ref: Reference, lang: CiteLang): Marked {
  const w = WORDS[lang];
  // The style sets everything in roman.
  const title = ref.title.replace(/<\/?i>/g, "") || `[${w.untitled}]`;
  const link = doiUrl(ref) ?? ref.url;
  const cited = ref.accessed?.year ? `[${w.cited} ${day(ref.accessed, lang)}]` : "";
  const available = ref.doi ? `doi: ${ref.doi}` : link && `${w.from} ${link}`;
  const pages = ref.pages && shortPages(ref.pages);
  const net = ref.url && !ref.doi ? " [Internet]" : "";
  const visit = ref.url && !ref.doi && cited ? ` ${cited}` : "";
  const end = (...parts: (string | undefined | false)[]) => [sentences(...parts), available].filter(Boolean).join(" ");

  if (ref.kind === "article" || ref.kind === "law") {
    const authors = people(ref.authors, ref.authorsCut);
    if (ref.kind === "law" && ref.number && ref.container && /stat\.?$/i.test(ref.container)) {
      const d = ref.issued;
      const when = d?.month ? `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.month - 1]}${d.day ? ` ${d.day}` : ""}, ${d.year}` : day(d, lang);
      return end(`${title}, ${ref.number}, ${[ref.volume, ref.container, ref.pages].filter(Boolean).join(" ")} (${when})`);
    }
    const journal = plain(ref.containerShort ?? ref.container ?? "").replace(/\.(?=\s|$)/g, "");
    const issue = ref.issue ?? (ref.kind === "law" ? ref.number : undefined);
    const volume = `${ref.volume ?? ""}${issue ? `(${issue})` : ""}`;
    const where = `${day(ref.issued, lang)}${visit}${volume ? `;${volume}` : ""}${pages ? `:${pages}` : ""}`;
    return end(authors, title, journal && `${journal}${net}`, where);
  }

  const role = (list: Name[], one: string, many: string, cut?: boolean) => list.length > 0 && `${people(list, cut)}, ${list.length > 1 || cut ? many : one}`;
  const editors = role(ref.editors, w.editor, w.editors, ref.editorsCut);
  const byEditors = ref.authors.length === 0 && ref.kind !== "chapter";
  const head = byEditors ? editors : people(ref.authors, ref.authorsCut);
  const edition = ref.edition && !isFirstEdition(ref.edition) && editionText(ref.edition, lang);
  const volume = ref.volume && `${w.vol} ${ref.volume}`;
  const translators = role(ref.translators, w.translator, w.translators);
  const publisher = ref.publisher ?? (ref.kind === "webpage" || ref.kind === "document" ? plain(ref.container ?? "") : "");
  const imprint = [ref.place, publisher].filter(Boolean).join(": ");
  const when = `${day(ref.issued, lang, ref.kind === "book" || ref.kind === "chapter")}${visit}`;
  const source = imprint ? `${imprint}; ${when}` : when;

  if (ref.kind === "chapter") {
    const book = `${plain(ref.container ?? "")}${net}`;
    return end(head, title, `${w.in}: ${editors ? `${editors}. ` : ""}${book}`, edition, volume, translators, source, pages && `p. ${pages}`);
  }
  let kind = "";
  if (ref.kind === "thesis") kind = ` [${(ref.genre ?? (ref.degree === "master" ? w.master : w.phd)).toLowerCase()}]`;
  else if (ref.genre && ref.kind !== "report") kind = ` [${ref.genre.toLowerCase()}]`;
  const number = ref.number && ref.kind === "report" && `${w.report} ${ref.number}`;
  return end(head, stop(`${title}${kind}${kind && net ? "" : net}`), edition, volume, !byEditors && editors, translators, source, number);
}
