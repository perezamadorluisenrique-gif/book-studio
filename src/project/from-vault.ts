// The other way round from to-vault.ts: read a folder of Markdown notes (a book note plus its chapters and
// images) and make book projects from it. Used to open a backup zip and to turn an Obsidian folder into a project.

import { bibliographyTargets } from "../engine/book-citations";
import { parseCoverDesign, type CoverDesign } from "../engine/cover/design";
import { longformLink, longformProject, longformTitle, readManifest, samePath } from "../engine/longform";
import { fmList, fmString, isManifestFrontmatter, type ManifestEntry } from "../engine/manifest";
import { splitFrontmatter } from "../engine/markdown";
import { createResolver } from "../engine/resolve";
import { isNotionExport, isNotionHtml, notionToProjects, type NotionReport } from "./from-notion";
import { joinScenes, splitHeadings } from "./from-longform";
import type { Project, ProjectAsset, ProjectChapter, SectionKind } from "./model";

/** Files to read from, whatever they came from (a zip, a folder the person picked). */
export interface ImportFiles {
  paths: string[];
  text(path: string): Promise<string>;
  bytes(path: string): Promise<Uint8Array>;
}

export interface ImportResult {
  /** One project per book note found. */
  projects: Project[];
  /** Notes listed in a book that could not be found. */
  missing: string[];
  /** What could not be brought along from a Longform project, in words. */
  warnings?: string[];
  /** Front matter lines that cannot be kept (lists of settings, nested values). */
  skipped: string[];
  /** What happened to a Notion export. */
  notion?: NotionReport;
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

/** Front matter keys that are layout settings; the rest are book details. */
const SETTING_KEYS = new Set(
  ["theme", "trim", "trim-size", "paper", "paper-color", "footnotes", "note-placement", "bleed", "chapter-start", "running-heads", "toc", "table-of-contents", "half-title", "hyphenate", "hyphenation", "easy-read", "easy-reading", "dyslexia", "font-size", "smart-quotes", "smart-typography", "scene-break", "style-size", "style-leading", "style-indent", "style-drop-cap", "style-scene-break", "style-margin-top", "style-margin-bottom", "style-margin-outside", "style-margin-inside"].map((k) => k.replace(/[\s_-]/g, "")),
);
const isSetting = (k: string) => SETTING_KEYS.has(k.toLowerCase().replace(/[\s_-]/g, ""));
const SKIPPED_KEYS = new Set(["book", "type", "cover-design", "cover-layout", "longform", "longform-project", "longform-chapter-level"]);
/** Properties of a Longform index note that are about the note, not the book. */
const NOTE_KEYS = new Set(["tags", "aliases", "cssclasses"]);

/** A front matter value as the plain text the project keeps, or null when it has no plain form. */
function plain(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) return v.join(", ");
  return null;
}

/**
 * The two properties that are not one line of text. Index terms are kept one per line, ending in a line break,
 * so a comma inside a term stays; the editions block is kept as JSON. `projectToVault` writes both back.
 */
function structured(key: string, v: unknown): [string, string] | null {
  const name = key.toLowerCase().replace(/[\s_-]/g, "");
  if (name === "indexterms") {
    const terms = fmList({ [key]: v }, key);
    return terms.length ? ["index-terms", `${terms.join("\n")}\n`] : null;
  }
  if (name === "editions" && v && typeof v === "object" && !Array.isArray(v)) return ["editions", JSON.stringify(v)];
  return null;
}

/** A note's title (its first level-1 heading, if it opens the note) and the text after it. */
export function splitChapterNote(text: string): { section?: string; title?: string; body: string } {
  const { frontmatter, body } = splitFrontmatter(text);
  const section = fmString(frontmatter, "section");
  // splitFrontmatter keeps the front matter's lines blank so line numbers stay right; drop them again.
  const lines = body.replace(/^\n+/, "").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const m = first >= 0 ? /^#\s+(.+?)\s*#*\s*$/.exec(lines[first]) : null;
  if (!m) return { section, body: body.replace(/^\n+/, "").replace(/\s+$/, "") };
  return { section, title: m[1], body: lines.slice(first + 1).join("\n").replace(/^\s*\n/, "").replace(/\s+$/, "") };
}

function baseName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.(md|markdown)$/i, "");
}

/**
 * Every book note in the files, in path order, then every Longform project that no book note names.
 */
async function findBooks(files: ImportFiles, resolve: (target: string, from: string) => string | null): Promise<string[]> {
  const books: string[] = [];
  const projects: string[] = [];
  const named = new Set<string>();
  for (const path of [...files.paths].sort()) {
    if (!/\.(md|markdown)$/i.test(path)) continue;
    const text = await files.text(path);
    if (!text.startsWith("---")) continue;
    const { frontmatter } = splitFrontmatter(text);
    if (isManifestFrontmatter(frontmatter)) books.push(path);
    else if (longformProject(frontmatter)) projects.push(path);
    const link = longformLink(frontmatter);
    const target = link ? resolve(link, path) : null;
    if (target) named.add(target);
  }
  return [...books, ...projects.filter((p) => !named.has(p))];
}

/** Make the images of the folder into project assets (the first one wins when two folders use a name). */
async function readAssets(files: ImportFiles): Promise<ProjectAsset[]> {
  const out = new Map<string, ProjectAsset>();
  for (const path of files.paths) {
    if (!IMAGE.test(path)) continue;
    const name = path.split("/").pop() ?? path;
    if (out.has(name.toLowerCase())) continue;
    out.set(name.toLowerCase(), { name, mime: MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream", data: await files.bytes(path) });
  }
  return [...out.values()];
}

export async function vaultToProjects(files: ImportFiles, opts: { now: number; newId(): string }): Promise<ImportResult> {
  const result: ImportResult = { projects: [], missing: [], skipped: [] };
  const resolve = createResolver(files.paths);
  const bookPaths = await findBooks(files, resolve);
  if (!bookPaths.length) return result;
  const assets = await readAssets(files);

  for (const bookPath of bookPaths) {
    const { manifest, longform, warnings } = await readManifest({ read: (p) => files.text(p), resolve, list: () => files.paths }, bookPath);
    if (warnings.length) (result.warnings ??= []).push(...warnings);
    const meta: Record<string, string> = {};
    const settings: Record<string, string> = {};
    for (const [k, v] of Object.entries(manifest.frontmatter)) {
      if (SKIPPED_KEYS.has(k.toLowerCase()) || (longform === bookPath && NOTE_KEYS.has(k.toLowerCase()))) continue;
      const kept = structured(k, v);
      if (kept) {
        meta[kept[0]] = kept[1];
        continue;
      }
      const s = plain(v);
      if (s === null) result.skipped.push(k);
      else (isSetting(k) ? settings : meta)[k] = s;
    }

    // The bibliography travels with the book; its images are shared by every book of the folder.
    const own = [...assets];
    const names: string[] = [];
    for (const target of bibliographyTargets(manifest.frontmatter)) {
      const path = resolve(target, bookPath);
      let name = (path ?? target).split("/").pop() ?? target;
      if (path) {
        while (own.some((a) => a.name.toLowerCase() === name.toLowerCase())) name = `_${name}`;
        own.push({ name, mime: /\.json$/i.test(name) ? "application/json" : "application/x-bibtex", data: await files.bytes(path) });
      } else result.missing.push(target);
      names.push(name);
    }
    if (names.length) {
      for (const k of Object.keys(meta)) if (k.toLowerCase() === "bibliography") delete meta[k];
      result.skipped = result.skipped.filter((k) => k.toLowerCase() !== "bibliography");
      meta.bibliography = names.join(", ");
    }

    const chapters: ProjectChapter[] = [];
    const lists: Record<SectionKind, string[]> = { front: [], body: [], back: [] };
    const find = (target: string, exact?: boolean): string | null => {
      const path = resolve(target, bookPath);
      return path && /\.(md|markdown)$/i.test(path) && (!exact || samePath(path) === samePath(target)) ? path : null;
    };
    const push = (matter: SectionKind, title: string, body: string, kind?: string) => {
      const id = `c${chapters.length + 1}`;
      chapters.push({ id, title, body, ...(kind ? { kind } : {}) });
      lists[matter].push(id);
    };
    const addChapter = async (e: ManifestEntry): Promise<void> => {
      const path = find(e.target, e.exact);
      if (!path) {
        result.missing.push(e.target);
        return;
      }
      const text = await files.text(path);
      if (e.splitHeadings) {
        const pieces = splitHeadings(text);
        if (pieces) {
          for (const p of pieces) push(e.matter, p.title ?? baseName(path), p.body);
          return;
        }
      }
      const note = splitChapterNote(text);
      let body = note.body;
      if (e.scenes) {
        const scenes: string[] = [];
        for (const target of e.scenes) {
          const scene = find(target, true);
          if (scene) scenes.push(await files.text(scene));
          else result.missing.push(target);
        }
        body = joinScenes([body, ...scenes]);
      }
      if (e.onlyWithText && !body.trim()) return;
      // An unnumbered chapter is kept that way by its kind, which a project's notes can say.
      push(e.matter, note.title ?? e.title ?? fmString(splitFrontmatter(text).frontmatter, "title") ?? baseName(path).replace(/^\d+[\s._-]+(?=\S)/, ""), body, note.section ?? (e.onlyWithText ? "other" : undefined));
    };
    for (const e of manifest.entries) {
      // A part is a line of the book note, not a note of its own.
      if (e.kind === "part") {
        const id = `c${chapters.length + 1}`;
        chapters.push({ id, title: e.title, body: "", kind: "part" });
        lists.body.push(id);
        continue;
      }
      await addChapter(e);
    }

    let coverDesign: CoverDesign | undefined;
    const layoutTarget = manifest.frontmatter["cover-design"] ?? manifest.frontmatter["cover-layout"];
    const layoutPath = typeof layoutTarget === "string" ? resolve(layoutTarget.replace(/^!?\[\[|\]\]$/g, ""), bookPath) : null;
    if (layoutPath) {
      try {
        coverDesign = parseCoverDesign(JSON.parse(await files.text(layoutPath))).design;
      } catch {
        result.skipped.push("cover-design");
      }
    }

    const title = (meta.title ?? "").trim() || baseName(bookPath);
    meta.title = title;
    const name = longform === bookPath ? longformTitle(bookPath, manifest.frontmatter) : title;
    const sections = (["front", "body", "back"] as SectionKind[]).filter((k) => lists[k].length).map((kind) => ({ kind, chapterIds: lists[kind] }));
    // Only the cover is a picture the book needs by name; the rest travel along so `![[image]]` links keep working.
    result.projects.push({ id: opts.newId(), name, meta, settings, sections, chapters, assets: own, updatedAt: opts.now, ...(coverDesign ? { coverDesign } : {}) });
  }
  return result;
}

export interface OpenOptions {
  now: number;
  newId(): string;
  /** The language given to a book whose files do not say one. */
  language?: string;
  /** Asked when a Notion export has pages that look like the writer's notes; true leaves them out. */
  leaveOut?(pages: string[]): Promise<boolean>;
}

/** Make projects from any folder or .zip that can hold a book: our own copies, Obsidian notes or a Notion export. */
export async function filesToProjects(files: ImportFiles, opts: OpenOptions): Promise<ImportResult> {
  const own = await vaultToProjects(files, opts);
  if (own.projects.length) return own;
  if (isNotionHtml(files.paths)) throw new Error("notion.html");
  if (!isNotionExport(files.paths)) return own;
  const base = { now: opts.now, newId: () => opts.newId(), language: opts.language };
  let { projects, report } = await notionToProjects(files, base);
  if (report.sideNotes.length && (await opts.leaveOut?.(report.sideNotes))) ({ projects, report } = await notionToProjects(files, { ...base, withoutSideNotes: true }));
  return { projects, missing: [], skipped: [], notion: report };
}
