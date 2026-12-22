// The bibliography files of a book project: what is accepted, and how they are kept (one asset per file, named in
// the front matter's `bibliography:` line). Plain functions, no screen code.

import { bibliographyTargets, citationStyleOf } from "../engine/book-citations";
import { parseBibtex, parseCslJson, writtenKey, type CitationStyle, type Reference } from "../engine/citations";
import { fmString } from "../engine/manifest";
import type { Project, ProjectAsset } from "./model";
import { safeName } from "./to-vault";

/** Biggest bibliography file accepted. */
export const MAX_BIBLIOGRAPHY_BYTES = 10 * 1024 * 1024;
export const BIBLIOGRAPHY_FILE = /\.(bib|bibtex|biblatex|json)$/i;

const norm = (k: string) => k.toLowerCase().replace(/[\s_-]/g, "");

/** The meta of a book with one key set, whatever its spelling was; an empty value takes it out. */
function withMeta(meta: Record<string, string>, key: string, value: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) if (norm(k) !== norm(key)) out[k] = v;
  if (value) out[key] = value;
  return out;
}

/** The text of a bibliography file. Old BibTeX files that are not UTF-8 are read as Windows Latin. */
export function bibliographyText(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

export interface BibliographyFile {
  name: string;
  /** References it holds, or null when the book names it but does not have it. */
  count: number | null;
  works: CitableWork[];
}

export interface CitableWork {
  /** How to cite it in a chapter: `[@garcia2020]`. */
  cite: string;
  /** Author, year and title, to know it by. */
  label: string;
}

function readRefs(name: string, text: string): Reference[] {
  return [...(/\.json$/i.test(name) ? parseCslJson(text) : parseBibtex(text)).refs.values()];
}

function workOf(r: Reference): CitableWork {
  const people = (r.authors.length ? r.authors : r.editors).map((n) => n.family);
  const who = people.length > 2 ? `${people[0]} et al.` : people.join(", ");
  return { cite: `[@${writtenKey(r.key)}]`, label: [who, r.issued?.year, r.title.replace(/<[^>]*>/g, "")].filter(Boolean).join(", ") };
}

const find = (p: Project, name: string): ProjectAsset | undefined => p.assets.find((a) => a.name.toLowerCase() === name.toLowerCase());

/** The bibliography files of a book, in its order. */
export function bibliographyFiles(p: Project): BibliographyFile[] {
  return bibliographyTargets(p.meta).map((name) => {
    const asset = find(p, name);
    if (!asset) return { name, count: null, works: [] };
    const works = readRefs(name, bibliographyText(asset.data)).map(workOf).sort((a, b) => a.label.localeCompare(b.label));
    return { name, count: works.length, works };
  });
}

/** Add a bibliography file to the book, or null when it has no references. A file with the same name is replaced. */
export function addBibliography(p: Project, fileName: string, data: Uint8Array, now: number): Project | null {
  const text = bibliographyText(data);
  const name = safeName(fileName, "references.bib");
  if (!readRefs(name, text).length) return null;
  const same = (n: string) => n.toLowerCase() === name.toLowerCase();
  const names = bibliographyTargets(p.meta);
  const next = names.some(same) ? names.map((n) => (same(n) ? name : n)) : [...names, name];
  const asset: ProjectAsset = { name, mime: /\.json$/i.test(name) ? "application/json" : "application/x-bibtex", data: new TextEncoder().encode(text) };
  return { ...p, assets: [...p.assets.filter((a) => !same(a.name)), asset], meta: withMeta(p.meta, "bibliography", next.join(", ")), updatedAt: now };
}

export function removeBibliography(p: Project, name: string, now: number): Project {
  const left = bibliographyTargets(p.meta).filter((n) => n !== name);
  return { ...p, assets: p.assets.filter((a) => a !== find(p, name)), meta: withMeta(p.meta, "bibliography", left.join(", ")), updatedAt: now };
}

/** The citation style of the book; APA when it names none (or one that doesn't exist). */
export function citationStyle(p: Project): CitationStyle {
  return citationStyleOf(fmString(p.meta, "citation-style")) ?? "apa";
}

export function setCitationStyle(p: Project, style: CitationStyle, now: number): Project {
  return { ...p, meta: withMeta(p.meta, "citation-style", style), updatedAt: now };
}
