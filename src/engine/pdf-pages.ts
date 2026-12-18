// Printing the pages of an embedded PDF inside the book is part of Book Studio Pro. The free
// edition reads no PDFs, so a PDF shows as a box with its name; the Pro overlay replaces this file.

import type { PDFDocument, PDFEmbeddedPage } from "pdf-lib";

/** Whether this build can put a PDF's pages in the book. */
export const PDF_PAGES_INCLUDED: boolean = false;

/** The size in points of each page of a PDF, or null when it can't be read (or in the free edition). */
export async function readPdfPages(_bytes: Uint8Array): Promise<{ width: number; height: number }[] | null> {
  return null;
}

/** One page of a PDF, ready to draw into `doc`; null in the free edition. */
export async function embedPdfPage(_doc: PDFDocument, _bytes: Uint8Array, _index: number): Promise<PDFEmbeddedPage | null> {
  return null;
}
