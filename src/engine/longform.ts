// Projects of the Longform plugin for Obsidian (https://github.com/kevboh/longform). A project is one "index"
// note with a `longform` property: a `scenes` project lists its scene notes (nested lists, in order), a `single`
// project is that note's own text. Nothing here writes: the project is only read, on every build.
//
// A book comes from either the index note itself, or a book note with `longform-project: "[[index]]"` whose
// details, front matter and back matter are its own and whose chapters follow the project.

import { fmGet, fmString, isManifestFrontmatter, parseManifest, type Manifest, type ManifestEntry, type ManifestPart } from "./manifest";

export interface LongformScene {
  title: string;
  /** 0 for a top-level scene. */
  indent: number;
}

export interface LongformProject {
  format: "single" | "scenes";
  title?: string;
  draftTitle?: string;
  /** Relative to the index note's folder. */
  sceneFolder: string;
  scenes: LongformScene[];
  /** Names (with `*` wildcards) the writer told Longform to leave out. */
  ignored: string[];
}

const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : undefined);

/** The `longform` property of an index note, read the way Longform reads it. Null when the note is not one. */
export function longformProject(fm: Record<string, unknown> | undefined | null): LongformProject | null {
  const entry = fm?.["longform"];
  if (!entry || typeof entry !== "object") return null;
  const e = entry as Record<string, unknown>;
  if (e.format !== "single" && e.format !== "scenes") return null;
  const scenes: LongformScene[] = [];
  // Each level of list inside the list is one level of indent.
  const walk = (v: unknown, indent: number): void => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, indent + 1));
    else {
      const title = text(v);
      if (title) scenes.push({ title, indent: Math.max(0, indent) });
    }
  };
  if (e.format === "scenes") walk(e.scenes ?? [], -1);
  const ignored = Array.isArray(e.ignoredFiles) ? e.ignoredFiles.map(text).filter((x): x is string => !!x) : [];
  return { format: e.format, title: text(e.title), draftTitle: text(e.draftTitle), sceneFolder: text(e.sceneFolder) ?? "/", scenes, ignored };
}

const folderOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const nameOf = (path: string): string => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

/** Two spellings of one path: folders copied from a Mac write accents apart from their letters. */
export const samePath = (path: string): string => path.normalize("NFC").toLowerCase();

function join(...parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.join("/").split("/")) {
    if (part === "..") out.pop();
    else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

/** The folder that holds a project's scenes ("" for the root). */
export function sceneFolderOf(indexPath: string, project: LongformProject): string {
  return join(folderOf(indexPath), project.sceneFolder);
}

interface Node {
  title: string;
  children: Node[];
}

function tree(scenes: LongformScene[]): Node[] {
  const roots: Node[] = [];
  const open: { indent: number; node: Node }[] = [];
  for (const s of scenes) {
    const node: Node = { title: s.title, children: [] };
    while (open.length && open[open.length - 1].indent >= s.indent) open.pop();
    (open.length ? open[open.length - 1].node.children : roots).push(node);
    open.push({ indent: s.indent, node });
  }
  return roots;
}

const allTitles = (nodes: Node[]): string[] => nodes.flatMap((n) => [n.title, ...allTitles(n.children)]);

/** The indent level that becomes a chapter (from 1): two levels of lists under a scene mean the top ones are parts. */
export function defaultChapterLevel(project: LongformProject): number {
  return project.scenes.some((s) => s.indent >= 2) ? 2 : 1;
}

/**
 * The project as the chapters and parts of a book. Scenes above `level` that hold others are parts; a scene at
 * `level` is a chapter, and the scenes inside it follow it after a scene break.
 */
export function longformEntries(indexPath: string, project: LongformProject, level = defaultChapterLevel(project)): (ManifestEntry | ManifestPart)[] {
  const base = { kind: "chapter" as const, matter: "body" as const, unnumbered: false, line: 1, exact: true };
  if (project.format === "single") return [{ ...base, target: indexPath, splitHeadings: true }];
  const folder = sceneFolderOf(indexPath, project);
  const note = (title: string) => join(folder, `${title}.md`);
  const out: (ManifestEntry | ManifestPart)[] = [];
  const add = (nodes: Node[], depth: number): void => {
    for (const n of nodes) {
      if (depth < level && n.children.length) {
        out.push({ kind: "part", title: n.title.replace(/^\d+[\s._-]+(?=\S)/, ""), line: 1 });
        // A part has no text of its own; when its note has some, that text is kept as an unnumbered chapter.
        out.push({ ...base, target: note(n.title), unnumbered: true, onlyWithText: true });
        add(n.children, depth + 1);
      } else {
        const scenes = allTitles(n.children).map(note);
        out.push({ ...base, target: note(n.title), ...(scenes.length ? { scenes } : {}) });
      }
    }
  };
  add(tree(project.scenes), 1);
  return out;
}

/** The notes of the scene folder that the project does not list (Longform's own compile leaves them out too). */
export function unlistedScenes(indexPath: string, project: LongformProject, paths: string[]): string[] {
  if (project.format !== "scenes") return [];
  const folder = samePath(sceneFolderOf(indexPath, project));
  const listed = new Set(project.scenes.map((s) => samePath(s.title)));
  // Longform's wildcards: `*` for any text, `?` for one character.
  const ignored = project.ignored.map((p) => new RegExp(`^${samePath(p).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i"));
  return paths
    .filter((p) => /\.md$/i.test(p) && p !== indexPath && samePath(folderOf(p)) === folder)
    .map(nameOf)
    .filter((n) => !listed.has(samePath(n)) && !ignored.some((re) => re.test(samePath(n))))
    .sort();
}

/** The target of `longform-project: "[[Index]]"` (also without quotes, or as a plain path). */
export function longformLink(fm: Record<string, unknown>): string | null {
  let v = fmGet(fm, "longform-project");
  while (Array.isArray(v) && v.length === 1) v = v[0];
  if (typeof v !== "string") return null;
  return v.trim().replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim() || null;
}

/** The name of a project in a list of books: its title, with the draft's name when it has one. */
export function longformTitle(indexPath: string, fm: Record<string, unknown>): string {
  const p = longformProject(fm);
  const title = fmString(fm, "title") ?? p?.title ?? nameOf(indexPath);
  return p?.draftTitle ? `${title} (${p.draftTitle})` : title;
}

export interface BookManifest {
  manifest: Manifest;
  /** The Longform index note the chapters come from. */
  longform?: string;
  warnings: string[];
}

/** Read a book note or a Longform index note, with the project's chapters put in. */
export async function readManifest(source: { read(path: string): Promise<string>; resolve(target: string, from: string): string | null; list?(): string[] }, path: string): Promise<BookManifest> {
  const manifest = parseManifest(await source.read(path));
  const fm = manifest.frontmatter;
  const link = longformLink(fm);
  const listsChapters = manifest.entries.some((e) => e.kind === "chapter");
  const own = longformProject(fm);
  // A Longform index that lists chapters as links of its own is an ordinary book note.
  if (!link && !(own && !(isManifestFrontmatter(fm) && listsChapters))) return { manifest, warnings: [] };

  const warnings: string[] = [];
  const indexPath = link ? source.resolve(link, path) : path;
  const indexFm = !indexPath ? null : indexPath === path ? fm : parseManifest(await source.read(indexPath)).frontmatter;
  const project = longformProject(indexFm);
  if (!indexPath || !project) return { manifest, warnings: [`The Longform project was not found: ${link}`] };

  const level = Number(fmString(fm, "longform-chapter-level"));
  const body = longformEntries(indexPath, project, level >= 1 ? Math.floor(level) : undefined);
  // In a book note, the front and back matter are its own; the chapters are the project's.
  const mine = link ? manifest.entries.filter((e) => e.kind === "chapter" && e.matter !== "body") : [];
  if (link && manifest.entries.some((e) => e.kind === "chapter" && e.matter === "body")) warnings.push("The chapters come from the Longform project; the chapter links in the book note were left out.");
  const matter = (m: "front" | "back") => mine.filter((e) => e.kind === "chapter" && e.matter === m);

  if (source.list) {
    const extra = unlistedScenes(indexPath, project, source.list());
    if (extra.length) warnings.push(`Not in the Longform project, so left out of the book: ${extra.join(", ")}`);
  }
  if (!link) fm.title ??= project.title ?? nameOf(path);
  return { manifest: { ...manifest, entries: [...matter("front"), ...body, ...matter("back")] }, longform: indexPath, warnings };
}

/** The book note made for a project: the book's details, and where its chapters come from. */
export function longformBook(indexPath: string, book: { title: string; author: string; language: string }): string {
  return [
    "---",
    "book: true",
    `title: ${JSON.stringify(book.title)}`,
    `author: ${JSON.stringify(book.author || "Your Name")}`,
    `language: ${JSON.stringify(book.language)}`,
    `longform-project: ${JSON.stringify(`[[${indexPath.replace(/\.md$/i, "")}]]`)}`,
    "theme: classic",
    "trim: 6x9",
    "---",
    "",
    "%% The chapters and their order come from the Longform project: change them there and this book follows.",
    "A scene indented under another is part of its chapter. With two levels of indent, the top one becomes parts.",
    "To choose the level that is a chapter (1 is the top one), add the property longform-chapter-level.",
    "Front and back matter are notes you list below, as links. %%",
    "",
    "## Front matter",
    "",
    "## Back matter",
    "",
  ].join("\n");
}
