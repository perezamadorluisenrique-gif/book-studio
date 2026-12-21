// Reads CSL-JSON, the format Zotero, Mendeley and Pandoc share.

import { parseDate } from "./dates";
import type { Library, Name, PartialDate, Reference, RefKind } from "./types";

type Obj = Record<string, unknown>;

const KINDS: Record<string, RefKind> = {
  "article-journal": "article", "article-magazine": "article", "article-newspaper": "article", article: "article", review: "article", "review-book": "article",
  book: "book", collection: "book", classic: "book", periodical: "book",
  chapter: "chapter", "entry-dictionary": "chapter", "entry-encyclopedia": "chapter", entry: "chapter", "paper-conference": "chapter",
  webpage: "webpage", post: "webpage", "post-weblog": "webpage",
  thesis: "thesis", report: "report",
  legislation: "law", bill: "law", legal_case: "law", regulation: "law", treaty: "law",
};

/** Text of a field; only the tags the printer knows are kept. */
function str(v: unknown): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v)
    .replace(/<(?!\/?(i|sup|sub)>)[^<>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s || undefined;
}

function people(v: unknown): Name[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap<Name>((n: unknown) => {
    if (!n || typeof n !== "object") return [];
    const o = n as Obj;
    const literal = str(o.literal);
    if (literal) return [{ family: literal, given: "", literal: true }];
    const family = [str(o["dropping-particle"]), str(o["non-dropping-particle"]), str(o.family)].filter(Boolean).join(" ");
    const given = str(o.given) ?? "";
    if (!family) return given ? [{ family: given, given: "", literal: true }] : [];
    const suffix = str(o.suffix);
    return [{ family, given, ...(given ? {} : { literal: true }), ...(suffix ? { suffix } : {}) }];
  });
}

function date(v: unknown): PartialDate | undefined {
  if (!v || typeof v !== "object") return parseDate(str(v) ?? "");
  const o = v as Obj;
  const parts = Array.isArray(o["date-parts"]) ? (o["date-parts"] as unknown[]) : [];
  const first = Array.isArray(parts[0]) ? (parts[0] as unknown[]).map(Number) : [];
  if (!first[0]) return parseDate(str(o.raw) ?? str(o.literal) ?? "");
  const out: PartialDate = { year: first[0] };
  if (first[1] >= 1 && first[1] <= 12) {
    out.month = first[1];
    if (first[2] >= 1 && first[2] <= 31) out.day = first[2];
  }
  const end = Array.isArray(parts[1]) ? Number((parts[1] as unknown[])[0]) : 0;
  if (end && end !== out.year) out.endYear = end;
  if (o.circa) out.circa = true;
  return out;
}

export function parseCslJson(source: string): Library {
  const refs = new Map<string, Reference>();
  const problems: Library["problems"] = [];
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    return { refs, problems: [{ message: "The file is not valid JSON." }] };
  }
  const items = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as Obj).items) ? ((data as Obj).items as unknown[]) : null;
  if (!items) return { refs, problems: [{ message: "The file is JSON but not a list of references (CSL-JSON)." }] };
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const o = item as Obj;
    const key = str(o["citation-key"]) ?? str(o.id);
    if (!key) {
      problems.push({ message: "A reference has no id, so it can't be cited." });
      continue;
    }
    if (refs.has(key)) {
      problems.push({ message: `The key "${key}" is used twice; the first one is kept.` });
      continue;
    }
    const type = str(o.type) ?? "";
    let kind: RefKind = KINDS[type] ?? "document";
    const container = str(o["container-title"]);
    if (kind === "chapter" && !container) kind = "document";
    const ref: Reference = { key, kind, authors: people(o.author), editors: people(o.editor), translators: people(o.translator), title: str(o.title) ?? "" };
    const set = <K extends keyof Reference>(k: K, v: Reference[K] | undefined) => {
      if (v !== undefined) ref[k] = v;
    };
    const genre = str(o.genre);
    set("issued", date(o.issued));
    set("original", date(o["original-date"]));
    set("accessed", date(o.accessed));
    set("shortTitle", str(o["title-short"]) ?? str(o.shortTitle));
    set("container", container);
    set("containerShort", str(o["container-title-short"]) ?? str(o.journalAbbreviation));
    set("publisher", str(o.publisher));
    set("place", str(o["publisher-place"]));
    set("edition", str(o.edition));
    set("volume", str(o.volume));
    set("issue", str(o.issue));
    set("number", str(o.number));
    set("pages", str(o.page)?.replace(/\s*[-–—]+\s*/g, "-"));
    set("genre", genre);
    if (kind === "thesis" && !genre) ref.degree = "phd";
    set("archive", kind === "thesis" ? str(o.archive) ?? str(o.source) : undefined);
    set("doi", str(o.DOI)?.replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, ""));
    set("url", str(o.URL));
    set("isbn", str(o.ISBN)?.split(/[\s;,]+/)[0]);
    refs.set(key, ref);
  }
  return { refs, problems };
}
