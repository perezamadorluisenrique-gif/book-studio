// The one shape every reference is turned into, whatever file it came from.

/** Titles and names may hold `<i>`, `<sup>` and `<sub>`; nothing else is markup. */
export type Marked = string;

export interface Name {
  /** Surname with its particle: "de la Fuente". */
  family: string;
  /** Given names or initials, as written. */
  given: string;
  /** "Jr.", "III". */
  suffix?: string;
  /** An organisation or a pen name: `family` is printed as it is. */
  literal?: boolean;
}

export interface PartialDate {
  year: number;
  month?: number;
  day?: number;
  /** Last year of a range. */
  endYear?: number;
  circa?: boolean;
  /** A date that is only words ("in press"). */
  text?: string;
}

export type RefKind = "book" | "chapter" | "article" | "webpage" | "thesis" | "report" | "law" | "document";

export interface Reference {
  key: string;
  kind: RefKind;
  authors: Name[];
  /** The author list ends with "and others". */
  authorsCut?: boolean;
  editors: Name[];
  editorsCut?: boolean;
  translators: Name[];
  issued?: PartialDate;
  original?: PartialDate;
  accessed?: PartialDate;
  title: Marked;
  shortTitle?: Marked;
  /** Journal, book or website the work is part of. */
  container?: Marked;
  /** The journal's abbreviation, for Vancouver. */
  containerShort?: string;
  publisher?: string;
  place?: string;
  edition?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  /** `pages` is the number of the article in its volume, not its pages. */
  articleNumber?: boolean;
  /** Report, law or series number. */
  number?: string;
  /** "Tesis doctoral", "Data set"… as the file says it. */
  genre?: string;
  /** Thesis level when the file only gives the entry type. */
  degree?: "phd" | "master";
  /** Database or repository that holds a thesis. */
  archive?: string;
  doi?: string;
  url?: string;
  isbn?: string;
}

/** What a bibliography file gave: its references, and what could not be read. */
export interface Library {
  refs: Map<string, Reference>;
  problems: { message: string; line?: number }[];
}

export type CitationStyle = "apa" | "iso690" | "vancouver";
export const CITATION_STYLES: CitationStyle[] = ["apa", "iso690", "vancouver"];

/** A piece of printed text. */
export interface Run {
  text: string;
  italic?: boolean;
  sup?: boolean;
  sub?: boolean;
  /** Web address the text links to. */
  href?: string;
  /** Key of the reference the text points at. */
  key?: string;
}
