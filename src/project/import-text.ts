// Turns a Markdown or plain-text manuscript into book chapters (C1 of the app plan).
// Pure code: text in, a list of chapters out. The screen only reads the file and calls this.
//
// Where a new chapter starts, in this order of preference:
//   1. lines that begin with "# " (a heading of level 1);
//   2. when there is a single "# " (the book's title) and several "## ", the "## " lines;
//   3. lines such as "Chapter 3", "Capítulo 3", "CHAPTER IV" or "Capítulo uno: El viaje", also in bold, and
//      "Prologue" or "Epílogo" next to them;
//   4. lines with only a number, when they count 1, 2, 3…
// Text with none of these becomes one chapter.

import type { Project, ProjectAsset, ProjectChapter, ProjectSection, SectionKind } from "./model";

export interface ImportedBook {
  /** The book's title when the text gives one (front matter or a lone "# " heading). */
  title?: string;
  author?: string;
  /** The subtitle, when the file gives one apart from the title. */
  subtitle?: string;
  language?: string;
  chapters: ProjectChapter[];
  sections: ProjectSection[];
  /** Short facts for the person: what was found and what was left out. */
  notes: string[];
}

/** Stands for "the short bold lines" among the title styles, for a Word file whose author used no styles. */
export const BOLD_LINES = "*bold*";

const NUMBER_WORDS =
  "uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|primero|primer|segundo|tercero|tercer|cuarto|quinto|" +
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|first|second|third|fourth|fifth";
/** "Chapter 3", "CAPÍTULO IV", "Capítulo uno: The trip" (the whole line is the title). */
const CHAPTER_LINE = new RegExp(`^\\s*(cap[ií]tulo|chapter|chapitre|capitolo|kapitel|глава|chương)\\s+(\\d{1,3}|[ivxlcdm]{1,7}|${NUMBER_WORDS})\\b[\\s.:\\-–—]*(.*)$`, "i");

/** Sections that stand next to numbered chapters: the whole line is the word. */
const NAMED_LINE = /^(?:pr[oó]logo?|prologue|ep[ií]logo|epilogue|prefacio|preface|foreword|introducci[oó]n|introduction|dedicatoria|dedication|agradecimientos|acknowledge?ments|nota (?:del autor|de la autora)|author['’]s note|afterword|about the author|(?:sobre|acerca de) (?:el autor|la autora|del autor))[.:]?$/i;

/** The words of a line of Markdown: no bold or italic marks, tags or backslashes. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/(\\[\s\S])|\*+|~~|<\/?(?:span|sup|sub)\b[^>]*>/g, "$1")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** A line without what only gives it its look: bold or italic marks and "{.center}". */
const bare = (l: string): string => plainText(l.replace(/\s*\{\.(?:center|right)\}\s*$/, ""));

/** True for a line that is a chapter title by itself: "Chapter 3", "Capítulo uno: El viaje". */
export function chapterLine(line: string): boolean {
  // Only a short line: a sentence that merely starts with "Chapter 3 shows…" stays text.
  const m = line.length > 100 ? null : CHAPTER_LINE.exec(line);
  const rest = m?.[3].trim() ?? "";
  return !!m && line.length <= 80 && !(/[.!?]$/.test(rest) && rest.split(/\s+/).length > 8);
}

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const numberOf = (l: string): number => {
  const m = /^\\?(\d{1,3}|[ivxIVX]{1,5})\\?[.)]?$/.exec(l);
  return m ? (/^\d/.test(m[1]) ? Number(m[1]) : ROMAN.indexOf(m[1].toLowerCase()) + 1) : 0;
};

const FRONT: [RegExp, string | undefined][] = [
  [/^(dedication|dedicatoria|dedicat[oó]rias?)$/i, "dedication"],
  [/^(introduction|introducci[oó]n|introdu[cç][aã]o)$/i, undefined],
  [/^(foreword|prefacio|preface|pr[ée]face|vorwort)$/i, undefined],
];
const BACK: [RegExp, string | undefined][] = [
  [/^(about the author|acerca del autor|sobre el autor|sobre la autora|acerca de la autora)$/i, "about-the-author"],
  [/^(acknowledge?ments|agradecimientos|afterword|postfacio|appendix|ap[eé]ndice|glossary|glosario|bibliography|bibliograf[ií]a|references|colophon)\b/i, undefined],
];

const PART_WORDS = `${NUMBER_WORDS}|primera|segunda|tercera|cuarta|quinta|sexta|s[eé]ptima|octava|novena|d[eé]cima`;
/** "Parte I", "Part Two", "Parte 3: El mar", "Primera parte", "First part". */
export const PART_TITLE = new RegExp(`^\\s*(?:(?:parte|part)\\s+(?:\\d{1,2}|[ivxlcdm]{1,6}|${PART_WORDS})\\b|(?:${PART_WORDS})\\s+(?:parte|part)\\b)[\\s.:\\-–—]*`, "i");

/** The name of text that came without one, until the book's language is known. */
const NO_TITLE = "Untitled";

/** What the pages before the first chapter are called in the book, by language. */
const OPENING: Record<string, string> = { en: "Opening Pages", es: "Páginas iniciales", fr: "Pages liminaires", de: "Vorspann", it: "Pagine iniziali", pt: "Páginas iniciais" };

export function openingTitle(language: string): string {
  return OPENING[language.toLowerCase().split(/[-_]/)[0]] ?? OPENING.en;
}

export function classify(title: string): { kind: SectionKind; section?: string } {
  const t = title.trim();
  for (const [re, section] of FRONT) if (re.test(t)) return { kind: "front", section };
  for (const [re, section] of BACK) if (re.test(t)) return { kind: "back", section };
  return { kind: "body" };
}

/** Read a "---" block at the very start: simple `key: value` lines only. */
function frontMatter(text: string): { meta: Record<string, string>; rest: string } {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { meta: {}, rest: text };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([\w-]+):[ \t]*(.*)$/.exec(line);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { meta, rest: text.slice(m[0].length) };
}

interface Cut {
  line: number;
  title: string;
}

/** Line numbers that are inside a fenced code block (``` or ~~~), so a "# comment" there is not a heading. */
function fenced(lines: string[]): boolean[] {
  const inside = new Array<boolean>(lines.length).fill(false);
  let fence: string | null = null;
  lines.forEach((l, i) => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (fence) {
      inside[i] = true;
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
    } else if (m) {
      fence = m[1];
      inside[i] = true;
    }
  });
  return inside;
}

function headings(lines: string[], inside: boolean[], level: number): Cut[] {
  const re = new RegExp(`^#{${level}}[ \\t]+(.+?)[ \\t#]*$`);
  const cuts: Cut[] = [];
  lines.forEach((l, i) => {
    if (inside[i]) return;
    const m = re.exec(l);
    // "# **The trip**" (Google Docs writes headings so): the title is the words.
    if (m) cuts.push({ line: i, title: m[1].trim().replace(/^(\*{1,3})([^*]+)\1$/, "$2") });
  });
  return cuts;
}

function chapterLines(lines: string[], inside: boolean[]): Cut[] {
  const cuts: Cut[] = [];
  let numbered = 0;
  lines.forEach((l, i) => {
    if (inside[i]) return;
    // On its own: nothing on the line above.
    if (l.length > 120 || (i > 0 && lines[i - 1].trim() !== "")) return;
    const line = bare(l);
    if (chapterLine(line)) numbered++;
    else if (!NAMED_LINE.test(line)) return;
    cuts.push({ line: i, title: line.replace(/[\s.:\-–—]+$/, "") });
  });
  return numbered ? cuts : numberLines(lines, inside);
}

/** Chapters with only a number for a title: 1, 2, 3… (or I, II, III…), at least three, with text between them. */
function numberLines(lines: string[], inside: boolean[]): Cut[] {
  const cuts: Cut[] = [];
  lines.forEach((l, i) => {
    if (inside[i] || l.length > 20 || (i > 0 && lines[i - 1].trim() !== "") || (lines[i + 1] ?? "").trim() !== "") return;
    if (numberOf(bare(l)) !== cuts.length + 1) return;
    const last = cuts[cuts.length - 1];
    if (last && countWords(lines.slice(last.line + 1, i).join(" ")) < 40) return;
    cuts.push({ line: i, title: bare(l).replace(/[\\.)]/g, "") });
  });
  return cuts.length >= 3 ? cuts : [];
}

/** The words of a text: runs of letters, digits and their accents (so "don't" is two and "2026" is one). */
export function words(text: string): string[] {
  return text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

/** How many words a text has. The Word import uses it to prove nothing was lost. */
export function countWords(text: string): number {
  return words(text).length;
}

const tidy = (s: string): string => s.replace(/^\n+/, "").replace(/\s+$/, "");

/** Split a manuscript into chapters. `fileName` (without folder) names the book when the text has no title. */
export function importText(raw: string, fileName = ""): ImportedBook {
  const notes: string[] = [];
  const text = (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).replace(/\r\n?/g, "\n");
  const { meta, rest } = frontMatter(text);
  const lines = rest.split("\n");
  const inside = fenced(lines);

  let title: string | undefined = meta.title;
  let skip = new Set<number>();
  let cuts = headings(lines, inside, 1);
  if (cuts.length === 1) {
    const h2 = headings(lines, inside, 2);
    if (h2.length >= 2) {
      title ??= cuts[0].title;
      skip = new Set([cuts[0].line]);
      cuts = h2;
      notes.push("title-heading");
    }
  }
  // A book in parts: "# Part I" lines with "## Chapter" lines below them. Both start a chapter; the parts are marked below.
  if (cuts.filter((c) => PART_TITLE.test(c.title)).length >= 2) {
    const h2 = headings(lines, inside, 2);
    if (h2.length) {
      cuts = [...cuts, ...h2].sort((a, b) => a.line - b.line);
      notes.push("parts");
    }
  }
  let how = "heading";
  if (!cuts.length) {
    cuts = chapterLines(lines, inside);
    how = "pattern";
  }
  if (!cuts.length) how = "none";

  const chapters: ProjectChapter[] = [];
  const sections: Record<SectionKind, string[]> = { front: [], body: [], back: [] };
  const add = (name: string, body: string): void => {
    const id = `c${chapters.length + 1}`;
    const c = classify(name);
    const chapter: ProjectChapter = { id, title: name || NO_TITLE, body: tidy(body) };
    if (c.section) chapter.kind = c.section;
    // A part has no text of its own: it is the divider before its chapters. One with text stays a chapter.
    else if (PART_TITLE.test(name) && !chapter.body.trim() && c.kind === "body") chapter.kind = "part";
    chapters.push(chapter);
    sections[c.kind].push(id);
  };
  const slice = (from: number, to: number): string =>
    lines
      .slice(from, to)
      .filter((_, i) => !skip.has(from + i))
      .join("\n");

  if (how === "none") {
    const name = meta.title ?? (fileName.replace(/\.[^.]+$/, "").trim() || "Untitled");
    add(name, lines.filter((_, i) => !skip.has(i)).join("\n"));
    title ??= fileName.replace(/\.[^.]+$/, "").trim() || undefined;
  } else {
    const first = cuts[0].line;
    const intro = tidy(slice(0, first));
    if (intro) {
      add(NO_TITLE, intro);
      notes.push("intro");
    }
    cuts.forEach((cut, i) => {
      const end = i + 1 < cuts.length ? cuts[i + 1].line : lines.length;
      add(cut.title, slice(cut.line + 1, end));
    });
    // A title page or a note before chapter one is not chapter one: in the front matter it takes no number.
    // When it is a good part of the book, the headings just start late, and the text stays with the chapters.
    const body = chapters.filter((c) => c.id !== "c1" && sections.body.includes(c.id)).reduce((n, c) => n + c.body.length, 0);
    if (intro && intro.length < body / 2) {
      sections.body.shift();
      sections.front.unshift("c1");
      notes.push("front");
    }
  }

  const order: SectionKind[] = ["front", "body", "back"];
  const out: ProjectSection[] = order.filter((k) => sections[k].length).map((k) => ({ kind: k, chapterIds: sections[k] }));
  if (how !== "none") notes.unshift(how);
  return { title, author: meta.author ?? meta.authors, language: meta.language ?? meta.lang, chapters, sections: out, notes };
}

export interface ImportOptions {
  id: string;
  now: number;
  /** The book's name; defaults to the text's title. */
  name?: string;
  fileName?: string;
  /** The language used when the text does not say one. */
  language?: string;
  /** Start the first-book guide (the four steps) on the new book. */
  guide?: boolean;
}

/** A new project made from chapters that were already split (also used by the Word import). */
export function projectFromImport(imported: ImportedBook & { assets?: ProjectAsset[] }, o: ImportOptions): Project {
  const name = o.name?.trim() || imported.title || o.fileName?.replace(/\.[^.]+$/, "").trim() || "Untitled";
  const language = imported.language ?? o.language ?? "en";
  const chapters = imported.notes.includes("front") ? imported.chapters.map((c) => (c.id === "c1" ? { ...c, title: openingTitle(language) } : c)) : imported.chapters;
  return {
    id: o.id,
    name,
    meta: { title: name, author: imported.author ?? "", language, ...(imported.subtitle ? { subtitle: imported.subtitle } : {}) },
    settings: { theme: "classic", trim: "6x9" },
    sections: imported.sections,
    chapters,
    assets: imported.assets ?? [],
    updatedAt: o.now,
    ...(o.guide ? { onboarding: 1 as const } : {}),
  };
}

/** A new project made from an imported manuscript. */
export function projectFromText(raw: string, o: ImportOptions): { project: Project; imported: ImportedBook } {
  const imported = importText(raw, o.fileName);
  return { project: projectFromImport(imported, o), imported };
}
