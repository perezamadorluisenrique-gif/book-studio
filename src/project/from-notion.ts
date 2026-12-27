// Opens what Notion gives in ··· → Export → Markdown & CSV as a book. Pure code: files in, projects out.
//
// What such an export looks like: every page is "Title <32 hex digits>.md" with its subpages and pictures in a
// folder next to it (named with or without the digits), a database is a .csv with one .md per row, and a page
// shows its subpages as links on lines of their own. The order of the book is the order of those links.
//
//   page at the top                    → the book; its text goes where it stands: opening pages, next chapter, closing pages
//   pages and headings over subpages   → parts, unless they only say "Manuscript", "Chapters" or "Back matter"
//   subpages of "Chapter 3" or of a page with a chapter's worth of text → its sections
//   every other page                   → a chapter

import type { ImportFiles } from "./from-vault";
import { chapterLine, classify, countWords, importText, openingTitle, PART_TITLE, projectFromImport } from "./import-text";
import type { Project, ProjectAsset, ProjectChapter, SectionKind } from "./model";

export interface NotionReport {
  pages: number;
  /** Databases left out because no row has text. */
  databases: string[];
  /** Pages whose properties (status, dates, tags) are not in the book. */
  properties: number;
  /** Subpages that are linked but are not in the export. */
  missing: string[];
  images: number;
  imagesNoAlt: number;
  /** Pictures that are not PNG or JPG. */
  unsupportedImages: number;
  /** Top pages that look like the writer's notes (characters, research…) and not like chapters. */
  sideNotes: string[];
}

export interface NotionResult {
  projects: Project[];
  report: NotionReport;
}

export interface NotionOptions {
  now: number;
  newId(): string;
  /** The language given to the book. */
  language?: string;
  /** Leave out the pages of `report.sideNotes`. */
  withoutSideNotes?: boolean;
}

const ID = /\s?[0-9a-f]{32}$/i;
const PAGE = /[\s/][0-9a-f]{32}\.md$/i;
/** The words of a link; they can have brackets, or a link of their own, inside. */
const WORDS = "((?:\\\\.|[^\\[\\]\\\\]|\\[(?:\\\\.|[^\\[\\]\\\\])*\\](?:\\([^()\\s]*\\))?)*)";
const LINK = new RegExp(`(!?)\\[${WORDS}\\]\\(((?:[^()\\s]|\\([^()]*\\))+)\\)`, "g");
const LINK_LINE = new RegExp(`^(\\s*)(?:(?:[-*]|\\d+\\.)\\s+(?:\\[[ xX]\\]\\s+)?)?\\[${WORDS}\\]\\(((?:[^()\\s]|\\([^()]*\\))+)\\)(.*)$`);
const NOTION_URL = /^https:\/\/(?:www\.|[\w-]+\.)?notion\.(?:so|site|com)\/\S*[0-9a-f]{32}(?:[?#]\S*)?$/i;
/** Stands, on a line of its own, for a subpage. */
const MARK = "\uE000";
const ICON = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F|\u20E3)+(?:\s+|$)/u;
const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|avif)$/i;

/** Names of pages where writers keep what is not in the book. */
const SIDE_NOTE =
  /^(?:the |my |las? |los |el |mis? )?(?:main |story |book |plot )?(?:characters?|character (?:sheets?|profiles?|bible)|cast|locations?|places|settings?|world ?building|world|research|sources|ideas?|brainstorm(?:ing)?|notes?|outlines?|time ?lines?|to[- ]?dos?|to[- ]?do list|tasks?|progress|word count(?: tracker)?|tracker|moodboard|inspiration|marketing|personajes?|fichas(?: de personajes?)?|lugares|localizaciones|escenarios|ambientaci[oó]n|mundo|investigaci[oó]n|documentaci[oó]n|fuentes|notas|esquemas?|escaleta|trama|cronolog[ií]a|l[ií]nea de tiempo|tareas|pendientes|progreso|inspiraci[oó]n|figuren|charaktere|orte|recherche|ideen|notizen|personnages|lieux|recherches?|id[ée]es|personagens|locais|pesquisa|ideias)$/i;

/** Names of pages and headings that hold the book and are not a part of it. */
const HOLDER =
  /^(?:the |my |el |la |los |mi )?(?:(?:first |final |rough )?(?:manuscript|draft)(?: \d+)?|chapters?|text|book|novel|story|contents?|table of contents|scenes?|manuscrito|cap[ií]tulos?|(?:primer )?borrador(?: \d+)?|texto|libro|novela|contenido|[ií]ndice|escenas?|manuskript|kapitel|manuscrit|chapitres?)$/i;
const FRONT_NAME = /^(?:front ?matter|preliminares|p[aá]ginas iniciales)$/i;
const BACK_NAME = /^(?:back ?matter|end ?matter|parte final|p[aá]ginas finales)$/i;

/** Text between the chapters longer than this is a chapter of its own. */
const SHORT = 60;

interface Node {
  kind: "page" | "db";
  path: string;
  title: string;
  /** The page's Markdown without its title line. */
  text: string;
  /** The columns of a database, and the titles of its rows in order. */
  columns: string[];
  rows: string[];
  children: Node[];
  parent?: Node;
}

/** True when the files are a Notion export in Markdown. */
export function isNotionExport(paths: string[]): boolean {
  return paths.some((p) => PAGE.test(p));
}

/** True for a Notion export in HTML, which this module does not read. */
export function isNotionHtml(paths: string[]): boolean {
  return !isNotionExport(paths) && paths.some((p) => /[\s/][0-9a-f]{32}\.html$/i.test(p));
}

const dirOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const fileOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const stem = (path: string): string => path.replace(/\.[^./]+$/, "");
const key = (path: string): string => path.normalize("NFC").toLowerCase();
const byName = (a: Node, b: Node): number => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });

/** A title without the page's icon ("🔒 Prologue"), which no book font prints. */
function withoutIcon(title: string): string {
  return title.replace(ICON, "").trim() || title.trim();
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Follow a relative link from a page to a file of the export. Notion encodes some paths twice. */
function finder(paths: string[]): (href: string, from: string) => string | undefined {
  const known = new Map(paths.map((p) => [key(p), p]));
  return (href, from) => {
    if (/^[a-z][a-z\d+.-]*:/i.test(href)) return undefined;
    const once = decode(href);
    for (const target of [once, decode(once), href]) {
      const out = dirOf(from) ? dirOf(from).split("/") : [];
      for (const part of target.split("/")) {
        if (part === "..") out.pop();
        else if (part && part !== ".") out.push(part);
      }
      const hit = known.get(key(out.join("/")));
      if (hit) return hit;
    }
    return undefined;
  };
}

/** The cells of a .csv file. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === "," || c === "\n") {
      row.push(cell);
      cell = "";
      if (c === "\n") {
        rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** Change the lines that are not inside a fenced code block. */
function outsideCode(text: string, change: (line: string) => string): string {
  let fence = "";
  return text
    .split("\n")
    .map((l) => {
      const m = /^\s*(`{3,}|~{3,})/.exec(l);
      if (fence) {
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = "";
        return l;
      }
      if (m) {
        fence = m[1];
        return l;
      }
      return change(l);
    })
    .join("\n");
}

/** How many headings of a level the text has. */
function countHeadings(text: string, level: number): number {
  let n = 0;
  const re = new RegExp(`^#{${level}}\\s`);
  outsideCode(text, (l) => {
    if (re.test(l)) n++;
    return l;
  });
  return n;
}

const lower = (text: string, by: number): string => outsideCode(text, (l) => l.replace(/^(#{1,6})(?=\s)/, (h) => "#".repeat(Math.min(6, h.length + by))));

/** A chapter's own headings start below the chapter's title. */
const underTitle = (text: string): string => (countHeadings(text, 1) ? lower(text, 1) : text);

/** Read every page and database and put each one under the page it belongs to. */
async function readTree(files: ImportFiles, find: ReturnType<typeof finder>): Promise<Node[]> {
  const nodes: Node[] = [];
  const fallback = new Map<string, string[]>();
  for (const path of [...files.paths].sort()) {
    const page = /\.md$/i.test(path);
    if (!page && !/\.csv$/i.test(path)) continue;
    const text = (await files.text(path)).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const name = stem(fileOf(path));
    if (page) {
      const m = /^\s*#[ \t]*(.*)(?:\n|$)/.exec(text);
      const title = m ? m[1].trim() : name.replace(ID, "").trim();
      nodes.push({ kind: "page", path, title: withoutIcon(title), text: m ? text.slice(m[0].length) : text, columns: [], rows: [], children: [] });
      continue;
    }
    const cells = parseCsv(text);
    const rows = cells.slice(1).map((r) => r[0].trim());
    // "Chapters <id>_all.csv" has the rows that the view of "Chapters <id>.csv" hides.
    if (/_all$/i.test(name)) fallback.set(key(stem(path).replace(/_all$/i, "")), rows);
    else nodes.push({ kind: "db", path, title: withoutIcon(name.replace(ID, "").trim()), text: "", columns: (cells[0] ?? []).map((c) => c.trim()), rows, children: [] });
  }
  for (const n of nodes) if (n.kind === "db") n.rows.push(...(fallback.get(key(stem(n.path))) ?? []));

  const at = new Map(nodes.map((n) => [n.path, n]));
  // The files each page links to on a line of its own (its subpages), and anywhere.
  const own = new Map<Node, Set<Node>>();
  const any = new Map<Node, Node[]>();
  for (const n of nodes) {
    const lines = new Set<Node>();
    const all: Node[] = [];
    outsideCode(n.text, (l) => {
      const line = LINK_LINE.exec(l);
      const sub = line && at.get(find(line[3], n.path) ?? "");
      if (sub && sub !== n) lines.add(sub);
      for (const m of l.matchAll(LINK)) {
        const to = at.get(find(m[3], n.path) ?? "");
        if (to && to !== n) all.push(to);
      }
      return l;
    });
    own.set(n, lines);
    any.set(n, all);
  }

  const folders = new Map<string, Node[]>();
  for (const n of nodes) {
    const full = key(stem(n.path));
    for (const f of new Set([full, full.replace(ID, "")])) folders.set(f, [...(folders.get(f) ?? []), n]);
  }
  const under = (n: Node, top: Node): boolean => {
    for (let p: Node | undefined = n; p; p = p.parent) if (p === top) return true;
    return false;
  };
  const adopt = (n: Node, parent: Node | undefined): void => {
    if (!parent || n.parent || under(parent, n)) return;
    n.parent = parent;
    parent.children.push(n);
  };
  for (const n of nodes) {
    const owners = (folders.get(key(dirOf(n.path))) ?? []).filter((o) => o !== n);
    adopt(n, owners.find((o) => own.get(o)?.has(n)) ?? owners[0]);
  }
  // Exports made without folders for subpages keep every page side by side: only the links tell. First the pages
  // with a line of their own, then the ones that are only mentioned in a table or a sentence.
  const beside = (n: Node, o: Node): boolean => dirOf(o.path) === dirOf(n.path) && !under(o, n);
  for (const n of nodes) if (!n.parent) adopt(n, nodes.find((o) => beside(n, o) && own.get(o)?.has(n)));
  for (const n of nodes) if (!n.parent) adopt(n, nodes.find((o) => beside(n, o) && any.get(o)?.includes(n)));

  for (const n of nodes) n.children = n.kind === "db" ? inRowOrder(n) : inLinkOrder(n, [...(own.get(n) ?? []), ...(any.get(n) ?? [])]);
  return nodes.filter((n) => !n.parent);
}

function inLinkOrder(n: Node, links: Node[]): Node[] {
  const linked = [...new Set(links)].filter((c) => c.parent === n);
  return [...linked, ...n.children.filter((c) => !linked.includes(c)).sort(byName)];
}

const NUMBERED = /^(?:\D{0,12}\s)?(\d{1,3})(?!\d)/;

/** The pages of a database as its table lists them; numbered titles ("Chapter 3") always count up. */
function inRowOrder(db: Node): Node[] {
  const left = [...db.children].sort(byName);
  const out: Node[] = [];
  for (const row of db.rows) {
    const i = left.findIndex((p) => key(p.title) === key(withoutIcon(row)));
    if (i >= 0) out.push(...left.splice(i, 1));
  }
  out.push(...left);
  const number = (p: Node): number => Number(NUMBERED.exec(p.title)?.[1] ?? NaN);
  const slots = out.map((p, i) => (Number.isNaN(number(p)) ? -1 : i)).filter((i) => i >= 0);
  const counted = slots.map((i) => out[i]).sort((a, b) => number(a) - number(b));
  if (counted.length >= 3 && new Set(counted.map(number)).size === counted.length) slots.forEach((slot, i) => (out[slot] = counted[i]));
  return out;
}

/** Turns the text of one page into the Markdown of a book, collecting the pictures and what was left out. */
class Cleaner {
  readonly report: NotionReport = { pages: 0, databases: [], properties: 0, missing: [], images: 0, imagesNoAlt: 0, unsupportedImages: 0, sideNotes: [] };
  readonly used = new Map<string, string>();
  private readonly taken = new Set<string>();
  private readonly times = new Map<string, number>();

  constructor(
    private readonly find: ReturnType<typeof finder>,
    private readonly nodes: Map<string, Node>,
  ) {}

  /** The page's text. A line that only links to one of its subpages becomes a MARK with the subpage's path. */
  page(n: Node): string {
    this.report.pages++;
    let text = this.withoutProperties(n);
    text = outsideCode(text, (l) => this.line(l, n));
    text = captions(quotes(text).replace(/(?:^[ \t]*>+[ \t]*\n)+(?=\n|(?![\s\S]))/gm, ""));
    return text.replace(/\n{3,}/g, "\n\n").replace(/^\s*\n/, "").trimEnd();
  }

  /** "Status: Draft" lines that Notion writes at the start of a row's page. */
  private withoutProperties(n: Node): string {
    if (n.parent?.kind !== "db") return n.text;
    const columns = new Set(n.parent.columns.slice(1).map(key));
    const lines = n.text.replace(/^(?:\s*\n)+/, "").split("\n");
    const first = /^([^:]+):(?:\s|$)/.exec(lines[0]);
    if (!first || !columns.has(key(first[1].trim()))) return n.text;
    this.report.properties++;
    // They end at the first blank line; a value can have line breaks.
    const end = lines.findIndex((l) => !l.trim());
    return end < 0 ? "" : lines.slice(end).join("\n");
  }

  private line(l: string, n: Node): string {
    const alone = LINK_LINE.exec(l);
    if (alone) {
      const [, indent, name, href, after] = alone;
      const path = this.find(href, n.path);
      const page = path ? this.nodes.get(path) : undefined;
      // "[Chapter 3](…) - needs an edit": the words stay, in that chapter.
      if (page && page.parent === n) return `${indent}${MARK}${page.path}${after.trim() ? `\n\n${this.words(after.trim(), n)}` : ""}`;
      if (!path && !after.trim() && (NOTION_URL.test(href) || /[0-9a-f]{32}\.(?:md|csv)$/i.test(href))) {
        this.report.missing.push(withoutIcon(name.replace(/\\(.)/g, "$1")));
        return "";
      }
    }
    return this.words(l, n);
  }

  private words(l: string, n: Node): string {
    return l
      .replace(/<img\s[^>]*notion\.so\/icons\/[^>]*>/gi, "")
      .replace(/^\s*<\/?details[^>]*>\s*$/i, "")
      .replace(/<\/?summary[^>]*>/gi, "")
      .replace(LINK, (all, bang: string, words: string, href: string) => {
        const path = this.find(href, n.path);
        if (bang) return path ? this.picture(path, words.replace(LINK, "$2")) : all;
        // A link to a page of Notion, in the export or not, would lead nowhere from a book.
        return path || NOTION_URL.test(href) || /[0-9a-f]{32}\.(?:md|csv|html)$/i.test(href) ? words : all;
      });
  }

  private picture(path: string, words: string): string {
    if (!/\.(png|jpe?g)$/i.test(path)) {
      if (PICTURE.test(path)) this.report.unsupportedImages++;
      return "";
    }
    let name = this.used.get(path);
    if (!name) {
      // Every page of an export can have its own "image.png".
      const [base, ext] = [stem(fileOf(path)).normalize("NFC").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "image", /\.png$/i.test(path) ? "png" : "jpg"];
      name = `${base}.${ext}`;
      const first = name.toLowerCase();
      let i = this.times.get(first) ?? 1;
      while (this.taken.has(name.toLowerCase())) name = `${base}-${++i}.${ext}`;
      this.times.set(first, i);
      this.taken.add(name.toLowerCase());
      this.used.set(path, name);
      this.report.images++;
    }
    // Without a caption Notion puts the file's name where the description goes.
    const alt = PICTURE.test(words) || /^(?:untitled|image)(?:\s*\d+)?$/i.test(words) || key(words) === key(stem(fileOf(path))) ? "" : words;
    if (!alt) this.report.imagesNoAlt++;
    return `![${alt}](${name})`;
  }
}

/** Callouts come as <aside> … </aside>, with their icon first: they become quotes, one inside another if need be. */
function quotes(text: string): string {
  let depth = 0;
  let indent = "";
  let first = false;
  return outsideCode(text, (l) => {
    let s = l;
    const open = /^(\s*)<aside>/i.exec(s);
    if (open) {
      if (!depth) indent = open[1];
      depth++;
      first = true;
      s = s.slice(open[0].length);
      if (!s.trim()) return depth > 1 ? `${indent}${">".repeat(depth - 1)}` : "";
    }
    if (!depth) return l;
    const inside = depth;
    const close = /<\/aside>\s*$/i.exec(s);
    if (close) {
      depth--;
      s = s.slice(0, close.index);
      if (!s.trim()) return depth ? `${indent}${">".repeat(depth)}` : "";
    }
    if (first) {
      s = s.trimStart().replace(ICON, "");
      // The icon can be alone on its line.
      if (!s.trim()) return inside > 1 ? `${indent}${">".repeat(inside - 1)}` : "";
      first = false;
    } else if (s.startsWith(indent)) s = s.slice(indent.length);
    return `${indent}${">".repeat(inside)}${s.trim() ? ` ${s}` : ""}`;
  });
}

/** Notion writes a picture's caption twice: as its description and again as the next paragraph. */
function captions(text: string): string {
  return text.replace(/^!\[((?:\\.|[^\]\\])+)\]\(([^()\s]+)\)[ \t]*\n\s*\n([^\n]+)(?=\n|$)/gm, (all, alt: string, name: string, next: string) =>
    next.trim() === alt.trim() ? `![${alt}](${name} "${alt.replace(/\\(.)/g, "$1").replace(/"/g, "”")}")` : all,
  );
}

const hasContent = (text: string): boolean => countWords(text) > 0 || /!\[/.test(text);

const isMark = (l: string): boolean => l.trimStart().startsWith(MARK);
const withoutMarks = (text: string): string => text.split("\n").filter((l) => !isMark(l)).join("\n");

/** What the pages after the last chapter are called in the book, by language. */
const closingTitle = (language: string): string => (/^es\b/i.test(language) ? "Páginas finales" : "Closing Pages");

/** The pages of a Notion export as books: one for each page at the top that has subpages. */
export async function notionToProjects(files: ImportFiles, opts: NotionOptions): Promise<NotionResult> {
  const find = finder(files.paths);
  const roots = await readTree(files, find);
  const every = new Map<string, Node>();
  const walk = (n: Node): void => {
    every.set(n.path, n);
    n.children.forEach(walk);
  };
  roots.forEach(walk);
  const cleaner = new Cleaner(find, every);
  const language = opts.language ?? "en";

  const written = (n: Node): boolean => hasContent(withoutLinks(n)) || n.children.some(written);
  const withoutLinks = (n: Node): string => withoutMarks(new Cleaner(find, every).page(n));

  /** Drop what has nothing for a book: tables whose rows are empty pages, and pages with neither name nor text. */
  const prune = (n: Node): void => {
    n.children = n.children.filter((c) => {
      if (c.kind === "db" && !written(c)) {
        cleaner.report.databases.push(c.title);
        return false;
      }
      return written(c) || !/^(?:untitled)?$/i.test(c.title);
    });
    n.children.forEach(prune);
  };
  roots.forEach(prune);

  const books: Node[] = [];
  const loose: Node[] = [];
  for (let root of roots) {
    // "Writing" with nothing but "My novel" inside: the book is the inner one.
    while (root.children.length === 1 && root.children[0].children.length && !hasContent(withoutLinks(root)) && !PART_TITLE.test(root.children[0].title)) root = root.children[0];
    if (root.children.length) books.push(root);
    else if (root.kind === "db") {
      if (root.title) cleaner.report.databases.push(root.title);
    } else if (written(root)) loose.push(root);
  }
  // Pages exported side by side, with no page above them, are the chapters of one book.
  if (loose.length > 1) books.push({ kind: "page", path: "", title: "Notion", text: "", columns: [], rows: [], children: loose.splice(0).sort(byName) });

  const projects: Project[] = [];
  const assetsOf = async (text: string): Promise<ProjectAsset[]> => {
    const out: ProjectAsset[] = [];
    const named = new Set([...text.matchAll(/\]\(([^()\s]+)/g)].map((m) => m[1]));
    for (const [path, name] of cleaner.used)
      if (named.has(name)) out.push({ name, mime: name.endsWith(".png") ? "image/png" : "image/jpeg", data: await files.bytes(path) });
    return out;
  };

  for (const root of loose) {
    const { chapters, sections } = onePage(root.title, withoutMarks(cleaner.page(root)).trim(), language);
    projects.push(projectFromImport({ title: root.title, chapters, sections, notes: [], assets: await assetsOf(chapters.map((c) => c.body).join("\n")) }, { id: opts.newId(), now: opts.now, language }));
  }

  for (const root of books) {
    const side = root.children.filter((c) => SIDE_NOTE.test(c.title));
    const chosen = side.length < root.children.length ? side : [];
    cleaner.report.sideNotes.push(...chosen.map((c) => c.title));
    if (opts.withoutSideNotes) root.children = root.children.filter((c) => !chosen.includes(c));
    const { chapters, sections } = new Binder(cleaner, language).bind(root);
    projects.push(projectFromImport({ title: root.title, chapters, sections, notes: [], assets: await assetsOf(chapters.map((c) => c.body).join("\n")) }, { id: opts.newId(), now: opts.now, language }));
  }
  return { projects, report: cleaner.report };
}

type Item = { kind: "text"; text: string } | { kind: "heading"; text: string; level: number } | { kind: "page"; path: string };

/** What a page that holds other pages has, in order: text, headings and its subpages. */
function itemsOf(text: string): Item[] {
  const items: Item[] = [];
  const lines = text.split("\n");
  const nextFilled = (i: number): string => lines.slice(i + 1).find((l) => l.trim()) ?? "";
  let at = -1;
  outsideCode(text, (l) => {
    at++;
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(l);
    // A toggle or a list item with subpages indented under it is a heading too.
    const toggle = /^(\s*)[-*]\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/.exec(l);
    const next = toggle ? nextFilled(at) : "";
    const last = items[items.length - 1];
    if (isMark(l)) items.push({ kind: "page", path: l.trim().slice(1) });
    else if (heading) items.push({ kind: "heading", text: plainTitle(heading[2]), level: heading[1].length });
    else if (toggle && isMark(next) && next.search(/\S/) > toggle[1].length) items.push({ kind: "heading", text: plainTitle(toggle[2]), level: 7 });
    else if (last?.kind === "text") last.text += `\n${l}`;
    else items.push({ kind: "text", text: l });
    return l;
  });
  return items;
}

const plainTitle = (s: string): string => withoutIcon(s.replace(/^(\*{1,3})([^*]+)\1$/, "$2"));

/** A piece of text without the dividers and blank lines around it. */
const trimmed = (text: string): string => text.replace(/^(?:[ \t]*(?:-{3,}|\*{3,})?[ \t]*(?:\n|$))+/, "").replace(/(?:\n[ \t]*(?:-{3,}|\*{3,})?[ \t]*)+$/, "").trimEnd();

/** Puts the pages of a book one after another as parts and chapters. */
class Binder {
  private readonly chapters: ProjectChapter[] = [];
  private readonly lists: Record<SectionKind, string[]> = { front: [], body: [], back: [] };
  /** Text met before the page it introduces. */
  private waiting: string[] = [];

  constructor(
    private readonly cleaner: Cleaner,
    private readonly language: string,
  ) {}

  bind(root: Node): { chapters: ProjectChapter[]; sections: Project["sections"] } {
    this.holder(root, undefined, true);
    const sections = (["front", "body", "back"] as SectionKind[]).filter((k) => this.lists[k].length).map((kind) => ({ kind, chapterIds: this.lists[kind] }));
    return { chapters: this.chapters, sections };
  }

  private add(title: string, body: string, place?: SectionKind, part = false): void {
    const id = `c${this.chapters.length + 1}`;
    const c = classify(title);
    const kind = part ? "part" : c.section;
    const text = part ? "" : [...this.waiting.splice(0), body].filter(Boolean).join("\n\n");
    this.chapters.push({ id, title: title || "Untitled", body: text, ...(kind ? { kind } : {}) });
    this.lists[part ? "body" : (place ?? c.kind)].push(id);
  }

  private page(n: Node, place?: SectionKind): void {
    if (n.kind === "page" && !n.children.length) this.add(n.title, underTitle(trimmedStart(withoutMarks(this.cleaner.page(n)))), place);
    else if (this.isChapter(n)) this.add(n.title, this.merged(n), place);
    else this.holder(n, place, false);
  }

  /** Whether the subpages of a page are its scenes: "Chapter 3", or a page that says as much as they do. */
  private isChapter(n: Node): boolean {
    if (n.kind === "db" || HOLDER.test(n.title) || FRONT_NAME.test(n.title) || BACK_NAME.test(n.title) || PART_TITLE.test(n.title)) return false;
    if (chapterLine(n.title)) return true;
    if (n.children.some((c) => c.children.length)) return false;
    const own = countWords(n.text.replace(LINK, ""));
    return own > 0 && own >= n.children.reduce((sum, c) => sum + countWords(c.text), 0) / n.children.length;
  }

  /** A page or a database whose subpages are chapters. */
  private holder(n: Node, inherited: SectionKind | undefined, root: boolean): void {
    let place = FRONT_NAME.test(n.title) ? "front" : BACK_NAME.test(n.title) ? "back" : inherited;
    const base = place;
    const silent = root || !!place || HOLDER.test(n.title);
    if (!silent) this.add(n.title, "", undefined, true);

    const items = n.kind === "page" && n.path ? itemsOf(this.cleaner.page(n)) : [];
    const lastPage = items.map((i) => i.kind).lastIndexOf("page");
    // Subpages without a line of their own go after the ones that have it.
    const listed = new Set(items.flatMap((i) => (i.kind === "page" ? [i.path] : [])));
    items.splice(lastPage < 0 ? items.length : lastPage + 1, 0, ...n.children.filter((c) => !listed.has(c.path)).map((c): Item => ({ kind: "page", path: c.path })));

    const kids = new Map(n.children.map((c) => [c.path, c]));
    const total = items.filter((i) => i.kind === "page").length;
    const seen = this.chapters.length;
    let title = silent ? "" : n.title;
    let text: string[] = [];
    let started = false;
    const flush = (end: boolean): void => {
      const body = trimmed(text.join("\n\n"));
      text = [];
      if (!hasContent(body)) return;
      if (root && !started) this.add(openingTitle(this.language), body, "front");
      else if (end && root) this.add(closingTitle(this.language), body, "back");
      else if (end && this.chapters.length > seen) {
        const last = this.chapters[this.chapters.length - 1];
        last.body = `${last.body}\n\n${body}`.trim();
      } else if (title && countWords(body) > SHORT) this.add(title, body, place);
      else this.waiting.push(body);
    };
    items.forEach((item, i) => {
      if (item.kind === "text") text.push(item.text.trim());
      else if (item.kind === "heading") {
        const next = items.findIndex((x, k) => k > i && x.kind === "heading" && x.level <= item.level);
        const under = items.slice(i + 1, next < 0 ? items.length : next).filter((x) => x.kind === "page");
        if (!under.length) {
          text.push(`## ${item.text}`);
          return;
        }
        flush(false);
        started = true;
        place = FRONT_NAME.test(item.text) ? "front" : BACK_NAME.test(item.text) ? "back" : base;
        title = "";
        // A heading over every subpage is the name of the list; one over pages that are left out has nothing to open.
        const named = place === base && !HOLDER.test(item.text) && (under.length < total || PART_TITLE.test(item.text));
        if (named && under.some((x) => x.kind === "page" && kids.has(x.path))) {
          title = item.text;
          this.add(title, "", undefined, true);
        }
      } else {
        const kid = kids.get(item.path);
        if (!kid) return;
        flush(false);
        started = true;
        title = "";
        this.page(kid, place);
        kids.delete(item.path);
      }
    });
    flush(true);
    // Nothing follows what was waiting: it closes the book.
    if (root && this.waiting.length) this.add(closingTitle(this.language), "", "back");
  }

  /** A page with its subpages as sections, each one where its link was. */
  private merged(n: Node): string {
    const kids = new Map(n.children.map((c) => [c.path, c]));
    const section = (c: Node): string => {
      kids.delete(c.path);
      return `## ${c.title}\n\n${lower(this.merged(c), 1)}`.trim();
    };
    const text = underTitle(n.kind === "page" ? this.cleaner.page(n) : "")
      .split("\n")
      .map((l) => {
        if (!isMark(l)) return l;
        const c = kids.get(l.trim().slice(1));
        return c ? `\n${section(c)}\n` : "";
      })
      .join("\n");
    return trimmedStart([text, ...[...kids.values()].map(section)].join("\n\n").replace(/\n{3,}/g, "\n\n")).trimEnd();
  }
}

const trimmedStart = (text: string): string => text.replace(/^(?:[ \t]*\n)+/, "");

/** A whole book written on one page: split at its headings, like any other text. */
function onePage(title: string, text: string, language: string): { chapters: ProjectChapter[]; sections: Project["sections"] } {
  const h1 = countHeadings(text, 1);
  if (!h1 && countHeadings(text, 2) < 2) {
    // The blank line keeps a divider at the start from being read as properties.
    const { chapters, sections } = importText(`\n${text}`, `${title}.md`);
    return { chapters, sections };
  }
  const { chapters, sections } = importText(`# ${title}\n\n${text}`);
  if (!h1) return { chapters: chapters.map((c) => (c.title === "Untitled" ? { ...c, title: openingTitle(language) } : c)), sections };
  const first = chapters[0];
  const rest = sections.map((s) => ({ ...s, chapterIds: s.chapterIds.filter((id) => id !== first.id) })).filter((s) => s.chapterIds.length);
  if (!first.body.trim()) return { chapters: chapters.slice(1), sections: rest };
  const front = rest.find((s) => s.kind === "front");
  if (front) front.chapterIds.unshift(first.id);
  return { chapters: chapters.map((c) => (c === first ? { id: c.id, title: openingTitle(language), body: c.body } : c)), sections: front ? rest : [{ kind: "front", chapterIds: [first.id] }, ...rest] };
}
