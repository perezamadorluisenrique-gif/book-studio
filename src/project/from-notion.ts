// Opens what Notion gives in ··· → Export → Markdown & CSV as a book. Pure code: files in, projects out.
//
// What such an export looks like: every page is "Title <32 hex digits>.md" with its subpages and pictures in a
// folder next to it (named with or without the digits), a database is a .csv with one .md per row, and a page
// shows its subpages as links on lines of their own. The order of the book is the order of those links.
//
//   page at the top       → the book (its own text goes to the opening pages)
//   its subpages          → chapters
//   subpages with subpages → a part with its chapters, or one chapter with sections when it has text of its own

import type { ImportFiles } from "./from-vault";
import { classify, countWords, importText, openingTitle, PART_TITLE, projectFromImport } from "./import-text";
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
const LINK = /(!?)\[((?:\\.|[^\]\\])*)\]\(((?:[^()\s]|\([^()]*\))+)\)/g;
const LINK_LINE = /^\s*(?:(?:[-*]|\d+\.)\s+)?\[((?:\\.|[^\]\\])*)\]\(((?:[^()\s]|\([^()]*\))+)\)\s*$/;
const ICON = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F|\u20E3)+(?:\s+|$)/u;
const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|avif)$/i;

/** Names of pages where writers keep what is not in the book. */
const SIDE_NOTE =
  /^(?:the |my |las? |los |el |mis? )?(?:main |story |book |plot )?(?:characters?|character (?:sheets?|profiles?|bible)|cast|locations?|places|settings?|world ?building|world|research|sources|ideas?|brainstorm(?:ing)?|notes?|outlines?|time ?lines?|to[- ]?dos?|to[- ]?do list|tasks?|progress|word count(?: tracker)?|tracker|moodboard|inspiration|marketing|personajes?|fichas(?: de personajes?)?|lugares|localizaciones|escenarios|ambientaci[oó]n|mundo|investigaci[oó]n|documentaci[oó]n|fuentes|notas|esquemas?|escaleta|trama|cronolog[ií]a|l[ií]nea de tiempo|tareas|pendientes|progreso|inspiraci[oó]n|figuren|charaktere|orte|recherche|ideen|notizen|personnages|lieux|recherches?|id[ée]es|personagens|locais|pesquisa|ideias)$/i;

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
      const sub = line && at.get(find(line[2], n.path) ?? "");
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

  constructor(
    private readonly find: ReturnType<typeof finder>,
    private readonly nodes: Map<string, Node>,
  ) {}

  /** `keep` receives the lines that only link to a subpage; they are not text of the book. */
  page(n: Node, keep?: (path: string) => string): string {
    this.report.pages++;
    let text = this.withoutProperties(n);
    text = outsideCode(text, (l) => this.line(l, n, keep));
    text = captions(quotes(text).replace(/(?:^>[ \t]*\n)+(?=\n|(?![\s\S]))/gm, ""));
    return text.replace(/\n{3,}/g, "\n\n").replace(/^\s*\n/, "").trim();
  }

  /** "Status: Draft" lines that Notion writes at the start of a row's page. */
  private withoutProperties(n: Node): string {
    if (n.parent?.kind !== "db") return n.text;
    const columns = new Set(n.parent.columns.slice(1).map(key));
    const lines = n.text.replace(/^\s*\n/, "").split("\n");
    let end = 0;
    while (end < lines.length) {
      const m = /^([^:]+):(?:\s|$)/.exec(lines[end]);
      if (!m || !columns.has(key(m[1].trim()))) break;
      end++;
    }
    if (end) this.report.properties++;
    return lines.slice(end).join("\n");
  }

  private line(l: string, n: Node, keep?: (path: string) => string): string {
    const alone = LINK_LINE.exec(l);
    if (alone) {
      const path = this.find(alone[2], n.path);
      const page = path && this.nodes.get(path);
      if (page) {
        // A link to one of its own subpages is the list of chapters; any other is a mention and keeps its words.
        if (keep) return keep(page.path);
        if (page.parent === n) return "";
      } else if (!path && (/^https:\/\/(?:www\.)?notion\.(?:so|site|com)\/\S*[0-9a-f]{32}(?:\?\S*)?$/i.test(alone[2]) || /[0-9a-f]{32}\.(?:md|csv)$/i.test(alone[2]))) {
        this.report.missing.push(withoutIcon(alone[1].replace(/\\(.)/g, "$1")));
        return "";
      }
    }
    return l
      .replace(/<img\s[^>]*notion\.so\/icons\/[^>]*>/gi, "")
      .replace(/^\s*<\/?details[^>]*>\s*$/i, "")
      .replace(/<\/?summary[^>]*>/gi, "")
      .replace(LINK, (all, bang: string, words: string, href: string) => {
        const path = this.find(href, n.path);
        if (bang) return path ? this.picture(path, words) : all;
        // A link to a file of the export would lead nowhere from a book.
        return path || /[0-9a-f]{32}\.(?:md|csv|html)$/i.test(href) ? words : all;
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
      const taken = new Set([...this.used.values()].map((x) => x.toLowerCase()));
      name = `${base}.${ext}`;
      for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base}-${i}.${ext}`;
      this.used.set(path, name);
      this.report.images++;
    }
    // Without a caption Notion puts the file's name where the description goes.
    const alt = PICTURE.test(words) || /^(?:untitled|image)(?:\s*\d+)?$/i.test(words) || key(words) === key(stem(fileOf(path))) ? "" : words;
    if (!alt) this.report.imagesNoAlt++;
    return `![${alt}](${name})`;
  }
}

/** Callouts come as <aside> … </aside>, with their icon first: they become quotes. */
function quotes(text: string): string {
  let inside = false;
  let first = false;
  return outsideCode(text, (l) => {
    let s = l;
    const open = /^\s*<aside>/i.exec(s);
    if (open && !inside) {
      inside = true;
      first = true;
      s = s.slice(open[0].length);
      if (!s.trim()) return "";
    }
    if (!inside) return l;
    const close = /<\/aside>\s*$/i.exec(s);
    if (close) {
      inside = false;
      s = s.slice(0, close.index);
      if (!s.trim()) return "";
    }
    if (first) {
      if (!s.trim()) return "";
      s = s.trimStart().replace(ICON, "");
      // The icon can be alone on its line.
      if (!s.trim()) return "";
      first = false;
    }
    return s.trim() ? `> ${s}` : ">";
  });
}

/** Notion writes a picture's caption twice: as its description and again as the next paragraph. */
function captions(text: string): string {
  return text.replace(/^!\[((?:\\.|[^\]\\])+)\]\(([^()\s]+)\)[ \t]*\n\s*\n([^\n]+)(?=\n|$)/gm, (all, alt: string, name: string, next: string) =>
    next.trim() === alt.trim() ? `![${alt}](${name} "${alt.replace(/\\(.)/g, "$1").replace(/"/g, "”")}")` : all,
  );
}

const hasContent = (text: string): boolean => countWords(text) > 0 || /!\[/.test(text);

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
  const withoutLinks = (n: Node): string => {
    const c = new Cleaner(find, every);
    return c.page(n, () => "");
  };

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
    while (root.children.length === 1 && root.children[0].children.length && !hasContent(withoutLinks(root))) root = root.children[0];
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
    for (const [path, name] of cleaner.used)
      if (text.includes(`](${name}`)) out.push({ name, mime: name.endsWith(".png") ? "image/png" : "image/jpeg", data: await files.bytes(path) });
    return out;
  };

  for (const root of loose) {
    const { chapters, sections } = onePage(root.title, cleaner.page(root), language);
    projects.push(projectFromImport({ title: root.title, chapters, sections, notes: [], assets: await assetsOf(chapters.map((c) => c.body).join("\n")) }, { id: opts.newId(), now: opts.now, language }));
  }

  for (const root of books) {
    const chapters: ProjectChapter[] = [];
    const lists: Record<SectionKind, string[]> = { front: [], body: [], back: [] };
    const add = (title: string, body: string, kind?: string, place?: SectionKind): void => {
      const id = `c${chapters.length + 1}`;
      const c = classify(title);
      chapters.push({ id, title: title || "Untitled", body, ...((kind ?? c.section) ? { kind: kind ?? c.section } : {}) });
      lists[place ?? c.kind].push(id);
    };

    const side = root.children.filter((c) => SIDE_NOTE.test(c.title));
    const chosen = side.length < root.children.length ? side : [];
    cleaner.report.sideNotes.push(...chosen.map((c) => c.title));
    const kids = opts.withoutSideNotes ? root.children.filter((c) => !chosen.includes(c)) : root.children;

    const intro: string[] = [];
    const before = new Map<Node, string>();
    if (root.kind === "page" && root.path) {
      const marks = cleaner.page(root, (path) => `\uE000${path}`);
      for (const block of blocksOf(marks)) {
        const heads = block.paths.map((p) => kids.find((k) => k.path === p)).filter((k): k is Node => !!k);
        // A heading that only announces subpages is the title of a part ("Part one") or of the list ("Chapters").
        if (block.heading && !block.text.trim() && block.paths.length) {
          if (heads.length) before.set(heads[0], block.heading);
        } else intro.push([block.heading ? `## ${block.heading}` : "", block.text.trim()].filter(Boolean).join("\n\n"));
      }
    }
    const opening = intro.filter(Boolean).join("\n\n");
    if (hasContent(opening)) add(openingTitle(language), opening, undefined, "front");

    const parts = before.size >= 2 || [...before.values()].some((h) => PART_TITLE.test(h));
    for (const kid of kids) {
      const part = before.get(kid);
      if (parts && part) add(part, "", "part", "body");
      const text = kid.kind === "page" ? cleaner.page(kid) : "";
      const inner = kid.children.flatMap((c) => (c.kind === "db" ? c.children : [c]));
      if (!inner.length) {
        add(kid.title, underTitle(text));
        continue;
      }
      const texts = inner.map((c) => merged(c, cleaner));
      const words = texts.reduce((n, t) => n + countWords(t), 0);
      if (countWords(text) > words / 10 && hasContent(text)) {
        // A chapter with scenes as subpages.
        add(kid.title, [underTitle(text), ...inner.map((c, i) => `## ${c.title}\n\n${countHeadings(texts[i], 1) ? lower(texts[i], 2) : lower(texts[i], 1)}`.trim())].join("\n\n"));
        continue;
      }
      // The only database of the page is the list of chapters, not a part of the book.
      const wrapper = kid.kind === "db" && kids.length === 1;
      if (hasContent(text)) add(kid.title, underTitle(text));
      else if (!wrapper) add(kid.title, "", "part", "body");
      inner.forEach((c, i) => add(c.title, underTitle(texts[i])));
    }

    const sections = (["front", "body", "back"] as SectionKind[]).filter((k) => lists[k].length).map((kind) => ({ kind, chapterIds: lists[kind] }));
    projects.push(projectFromImport({ title: root.title, chapters, sections, notes: [], assets: await assetsOf(chapters.map((c) => c.body).join("\n")) }, { id: opts.newId(), now: opts.now, language }));
  }
  return { projects, report: cleaner.report };
}

/** A page and everything below it as one text. */
function merged(n: Node, cleaner: Cleaner): string {
  const text = n.kind === "page" ? cleaner.page(n) : "";
  const inner = n.children.flatMap((c) => (c.kind === "db" ? c.children : [c]));
  if (!inner.length) return text;
  return [underTitle(text), ...inner.map((c) => `## ${c.title}\n\n${lower(underTitle(merged(c, cleaner)), 1)}`.trim())].filter(Boolean).join("\n\n");
}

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

/** The text of the top page cut at its headings, with the subpages listed under each one. */
function blocksOf(text: string): { heading: string; text: string; paths: string[] }[] {
  const out = [{ heading: "", text: "", paths: [] as string[] }];
  outsideCode(text, (l) => {
    const last = out[out.length - 1];
    const h = /^#{1,3}\s+(.+?)\s*$/.exec(l);
    if (h) out.push({ heading: withoutIcon(h[1].replace(/^(\*{1,3})([^*]+)\1$/, "$2")), text: "", paths: [] });
    else if (l.startsWith("\uE000")) last.paths.push(l.slice(1));
    else last.text += `${l}\n`;
    return l;
  });
  return out;
}
