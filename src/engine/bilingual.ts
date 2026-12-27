// The bilingual edition (the original on left-hand pages, its translation facing it) is part of Book Studio
// Pro. The free edition only says so when a book asks for one; the Pro overlay replaces this file.

import type { BookLoader, Facing, FacingHost } from "./bilingual-types";
import type { LoadOptions, VaultSource } from "./book";
import type { Book } from "./model";

export type { Facing, FacingHost } from "./bilingual-types";

/** The second book of a bilingual edition. */
export interface Translation {
  book: Book;
}

/** Reads the book named by `translation: "[[Other book]]"` and pairs its paragraphs with the original's. */
export async function loadTranslation(_source: VaultSource, book: Book, _fm: Record<string, unknown>, _opts: LoadOptions, _load: BookLoader): Promise<Translation | undefined> {
  if (book.settings.translation?.startsWith("[[")) {
    book.warnings.push({ message: "Printing a translation on the facing pages is part of Book Studio Pro. Only this book's own text is printed.", src: { file: book.manifestPath, line: 1 } });
  }
  return undefined;
}

export function facingPages(_book: Book, _host: FacingHost): Facing | null {
  return null;
}

/** The book as the EPUB sets it: with every translated passage under its original. */
export function ebookOf(book: Book): Book {
  return book;
}
