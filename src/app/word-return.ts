// Bringing an editor's corrections back from Word is part of Book Studio Pro. The Pro overlay replaces this file; here it adds nothing.

import type { VaultSource } from "../engine/book";
import type { StudioHost } from "./host";

export interface WordContext {
  host: StudioHost;
  source: VaultSource;
  /** The path of the open book's note. */
  path: string;
  title: string;
  /** A stable name for the open book, to keep things under. */
  key: string;
  /** Whether the license that opens this is there. */
  paid: boolean;
  /** Build the book again, after its notes were written. */
  refresh(): Promise<void>;
}

export class WordReturn {
  /** What goes under the button that makes the Word copy. Called again when the book was rebuilt. */
  draw(_ctx: WordContext): HTMLElement | null {
    return null;
  }
}
