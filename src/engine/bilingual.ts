// The bilingual edition (the original on left-hand pages, its translation facing it) is part of Book Studio
// Pro. The free edition only says so when a book asks for one; the Pro overlay replaces this file.

import type { LoadOptions, VaultSource } from "./book";
import type { FlowBuilder, FlowEnv } from "./layout/blocks";
import type { TocLine } from "./layout/front";
import type { FlowPage, FootnoteSource } from "./layout/paginate";
import type { Book, BookMeta, BookSettings, Chapter, Matter, Note } from "./model";

/** The second book of a bilingual edition. */
export interface Translation {
  book: Book;
}

export type BookLoader = (source: VaultSource, manifestPath: string, overrides: Partial<BookSettings>, opts: LoadOptions) => Promise<Book>;

/** Reads the book named by `translation: "[[Other book]]"` and pairs its paragraphs with the original's. */
export async function loadTranslation(_source: VaultSource, book: Book, _fm: Record<string, unknown>, _opts: LoadOptions, _load: BookLoader): Promise<Translation | undefined> {
  if (book.settings.translation?.startsWith("[[")) {
    book.warnings.push({ message: "Printing a translation on the facing pages is part of Book Studio Pro. Only this book's own text is printed.", src: { file: book.manifestPath, line: 1 } });
  }
  return undefined;
}

/** What the page layout lends to the facing pages. */
export interface FacingHost {
  env: FlowEnv;
  original: FlowBuilder;
  /** Another flow builder like the original's, for its language or the translation's. */
  builder(translation: boolean, change: Partial<FlowEnv>): FlowBuilder;
  foot?: FootnoteSource;
  dropCap(ch: Chapter): boolean;
  /** Pages set before for the same chapters, as `[left, right, left, right…]`. */
  cached(key: string, make: () => FlowPage[]): FlowPage[];
}

export interface Facing {
  /** What the front pages say, in both languages: the half-title, the title page, the copyright page and the rest. */
  front: { half: BookMeta; title: BookMeta; legal: BookMeta };
  /** The chapters in order: the original's, and the translation's that have no counterpart. */
  chapters(matter: Matter): Chapter[];
  /** The translated chapter that faces this one. */
  counterpart(ch: Chapter): Chapter | undefined;
  /** The builder for a chapter's or a note's language. */
  builderFor(item: Chapter | Note): FlowBuilder;
  notes: Note[];
  /** A pair of chapters as pages: left, right, left, right… */
  pages(ch: Chapter): FlowPage[];
  notesPages(chapters: Chapter[], title: string): FlowPage[];
  /** The contents of each language: left, right… */
  contents(lines: TocLine[]): FlowPage[];
}

export function facingPages(_book: Book, _host: FacingHost): Facing | null {
  return null;
}

/** The book as the EPUB sets it: with every translated passage under its original. */
export function ebookOf(book: Book): Book {
  return book;
}
