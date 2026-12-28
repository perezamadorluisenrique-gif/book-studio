// The book model every output (print PDF, EPUB, preview, audit) is built from.

import type { Translation } from "./bilingual";
import type { CoverDesign } from "./cover/design";
import type { Binding } from "./trims";

export interface SourceRef {
  file: string;
  line: number; // 1-based
}

export interface InlineStyle {
  italic?: boolean;
  bold?: boolean;
  code?: boolean;
  smallCaps?: boolean;
  strike?: boolean;
  sup?: boolean;
  sub?: boolean;
  /** Part of a formula (from `$...$`): typography rules skip it. */
  math?: boolean;
  href?: string;
  /** The language of the run when it is not the book's (bilingual editions). */
  lang?: string;
  /** The bibliography entry a citation points at (`entry` of its paragraph). */
  ref?: string;
}

export type Inline =
  | { kind: "text"; text: string; style: InlineStyle }
  | { kind: "break" }
  /** `again` marks a later call of a note already printed where it was first called: it prints the number alone. */
  | { kind: "noteRef"; noteId: string; again?: true };

export interface ImageRef {
  /** Vault path of the image, or "" when the link could not be resolved. */
  path: string;
  /** The link text as written, for messages. */
  target: string;
  alt: string;
  caption?: string;
  /** Marked decorative by the author (alt "decorative" or "-"): no description needed. */
  decorative: boolean;
  /** Drawn from a ```mermaid block; its description comes from accTitle/accDescr. */
  diagram?: boolean;
  /** A diagram marked `%% landscape`: printed turned a quarter, so its long side runs up the page. */
  landscape?: boolean;
  /** The width the author gave in Obsidian (`![[img.png|300]]`), in CSS pixels. */
  width?: number;
}

/** A PDF to print inside the book: its path and the size of each page in points. Only Book Studio Pro fills it in. */
export interface PdfInsert {
  path: string;
  pages: { width: number; height: number }[];
}

export type Block =
  | { kind: "paragraph"; id: string; inlines: Inline[]; src: SourceRef; /** Set with `{.center}` or `{.right}` at the end of the paragraph. */ align?: "center" | "right"; /** An entry of the bibliography, set with a hanging indent: its id, "ref-3". */ entry?: string }
  | { kind: "heading"; id: string; level: number; inlines: Inline[]; src: SourceRef }
  | { kind: "sceneBreak"; id: string; src: SourceRef }
  | { kind: "pageBreak"; id: string; src: SourceRef }
  | { kind: "blockquote"; id: string; blocks: Block[]; src: SourceRef; /** A PDF whose pages the print PDF carries (Pro); every other output shows the box. */ pdf?: PdfInsert; /** An Obsidian callout: every paragraph is set flush left, with no first-line indent. */ callout?: boolean; /** Not a quote: a passage in another language, for the EPUB of a bilingual edition. */ lang?: string }
  | { kind: "list"; id: string; ordered: boolean; start: number; items: Block[][]; src: SourceRef; /** Per item: `- [ ]` false, `- [x]` true, a plain item null; absent when no item is a task. */ tasks?: (boolean | null)[] }
  | { kind: "code"; id: string; text: string; src: SourceRef; /** The fence's info string, e.g. "mermaid". */ lang?: string }
  | { kind: "image"; id: string; image: ImageRef; src: SourceRef }
  | { kind: "table"; id: string; header: Inline[][]; rows: Inline[][][]; align: ("left" | "center" | "right" | null)[]; src: SourceRef };

export interface Note {
  id: string;
  /** Number shown in the text, restarting in each chapter. */
  number: number;
  blocks: Block[];
  src: SourceRef;
}

export type Matter = "front" | "body" | "back";

/** EPUB structural semantics; also drives print styling of unnumbered sections. */
export type SectionType =
  | "chapter"
  | "part"
  | "prologue"
  | "epilogue"
  | "foreword"
  | "preface"
  | "introduction"
  | "acknowledgments"
  | "afterword"
  | "appendix"
  | "glossary"
  | "bibliography"
  | "colophon"
  | "other";

export interface Chapter {
  id: string;
  matter: Matter;
  type: SectionType;
  title: Inline[];
  /** Plain-text title, for the TOC, running heads and metadata. */
  titleText: string;
  subtitle?: string;
  /** A picture that opens the chapter (`chapter-image:` in the chapter note). */
  openerImage?: ImageRef;
  /** 1-based chapter number for numbered body chapters, undefined otherwise. */
  number?: number;
  /** 1-based number of a part, counted separately for box-set volumes. */
  partNumber?: number;
  /** A part page that opens one book of a box set. */
  volume?: boolean;
  blocks: Block[];
  notes: Note[];
  file?: string;
  src?: SourceRef;
}

export interface BookMeta {
  title: string;
  subtitle?: string;
  authors: string[];
  language: string;
  publisher?: string;
  isbnPrint?: string;
  isbnEbook?: string;
  description?: string;
  copyright?: string;
  edition?: string;
  year?: string;
  dedication?: string;
  epigraph?: string;
  epigraphSource?: string;
  alsoBy?: string[];
  /** Who translated the texts of a bilingual edition, and the line that says so on the title page (Pro). */
  translators?: { name: string; line: string }[];
  subjects: string[];
  series?: string;
  seriesNumber?: number;
  cover?: ImageRef;
  accessibilitySummary?: string;
  /** The `editions:` block of the manifest, as written: edition id → its settings. */
  editions: Record<string, Record<string, unknown>>;
  /** Index terms from the manifest, one per entry; see index-terms.ts for the syntax. */
  indexTerms: string[];
  /** What the full paperback cover needs beyond the front image. */
  coverDesign: CoverTexts;
  /** The cover as layers, from the file named by `cover-design:`. When present it replaces the typeset cover. */
  coverLayout?: CoverDesign;
}

/** The texts and colours the typeset cover is made from. */
export interface CoverTexts {
  /** Paragraphs for the back cover, from `back-blurb` or a note it links to. */
  blurb: string[];
  /** Short line above the blurb (`tagline`). */
  tagline?: string;
  /** Author bio paragraphs for the back cover. */
  bio: string[];
  photo?: ImageRef;
  /** Hex colour of the cover paper, e.g. "#1f2a44". */
  background?: string;
  /** Hex colour of the cover text; chosen for contrast with the background when absent. */
  ink?: string;
  /** Text for the spine when it should not be the title. */
  spineTitle?: string;
}

export interface ImageAsset {
  path: string;
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
  /** A PNG with an alpha channel; printers flatten transparency, which can change how it looks. */
  alpha?: boolean;
  /** EXIF orientation (2–8) of a JPEG whose stored pixels are turned; width and height are already the displayed ones. */
  orientation?: number;
  /** Resolution it prints at when it has room (a drawn diagram); others print at 150 ppi or fill the measure. */
  ppi?: number;
}

export interface Book {
  meta: BookMeta;
  chapters: Chapter[];
  images: Map<string, ImageAsset>;
  /** The bytes of each PDF in `pdf` blocks (Pro). */
  pdfs?: Map<string, Uint8Array>;
  /** Citations in the PDF link to their entry (`pdf-links: true`). Off for print: KDP asks for files without annotations. */
  pdfLinks?: boolean;
  settings: BookSettings;
  /** The same book in another language, set on the facing pages (Pro). */
  translation?: Translation;
  /** Where the book came from, for messages and audit locations. */
  manifestPath: string;
  /** Notes embedded with ![[…]], so editing one rebuilds the preview. */
  embeds: Set<string>;
  warnings: BookWarning[];
}

export interface BookWarning {
  message: string;
  src?: SourceRef;
}

export type ChapterStart = "recto" | "any";
export type RunningHeads = "author-title" | "title-chapter" | "none";

export type Paper = "white" | "cream" | "color";

/**
 * Where the printed notes go: at the end of the book, at the end of each chapter, or at the foot of the page.
 * A note called more than once is printed at its first call with "page", and on every page that calls it with
 * "every-page". The EPUB has no page feet: it puts them at the end of the chapter with "chapter", else at the end.
 */
export type NotePlacement = "end" | "chapter" | "page" | "every-page";

/** What a person may change about the style they picked. Every field is optional; resolveTheme() applies and limits them. */
export interface StyleOverrides {
  /** Body size in points. */
  size?: number;
  /** Line spacing as a multiple of the size (1.2 to 1.5). */
  leading?: number;
  /** Margins in inches; any side left out keeps the style's. */
  margins?: { top?: number; bottom?: number; outside?: number; inside?: number };
  /** First-line indent in ems. */
  indent?: number;
  /** Drop cap height in lines; 0 for none. */
  dropCap?: 0 | 2 | 3;
  /** Glyph for scene breaks. */
  sceneBreak?: string;
}

export interface BookSettings {
  theme: string;
  trim: string;
  /** Paperback (the default) or hardcover; sets the trim sizes and page range KDP accepts. */
  binding?: Binding;
  /** Interior paper, which sets the spine width. */
  paper: Paper;
  footnotes: NotePlacement;
  bleed: boolean;
  chapterStart: ChapterStart;
  runningHeads: RunningHeads;
  toc: boolean;
  halfTitle: boolean;
  hyphenate: boolean;
  /** Body size override in points; undefined keeps the theme's size. */
  fontSize?: number;
  smartTypography: boolean;
  sceneBreak?: string;
  /** The person's changes to the style; see resolveTheme(). */
  style?: StyleOverrides;
  /** Easy reading edition (for dyslexia and low vision): see easyReading() in themes.ts. Off when absent. */
  easyRead?: boolean;
  /** The book note of the translation, as a link, for a bilingual edition (Pro). "" is none. */
  translation?: string;
}

export const DEFAULT_SETTINGS: BookSettings = {
  theme: "classic",
  trim: "6x9",
  paper: "white",
  footnotes: "end",
  bleed: false,
  chapterStart: "recto",
  runningHeads: "author-title",
  toc: true,
  halfTitle: true,
  hyphenate: true,
  smartTypography: true,
};

/** Plain text of inline content, as used for offsets shared by print layout and EPUB page markers. */
export function inlineText(inlines: Inline[]): string {
  let out = "";
  for (const i of inlines) {
    if (i.kind === "text") out += i.text;
    else if (i.kind === "break") out += "\n";
  }
  return out;
}

/** Id of the endnotes section, shared by the print layout and the EPUB. */
export const NOTES_ID = "notes";

/** Id of the back-of-book index section. */
export const INDEX_ID = "index";

export function notesHeadingId(chapterId: string): string {
  return `${chapterId}-notes`;
}
