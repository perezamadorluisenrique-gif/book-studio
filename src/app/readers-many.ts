// Several beta readers at once are part of Book Studio Pro. The Pro overlay replaces this file; here it adds nothing.

import type { ReaderComment, ReaderFile } from "../readers/comments";
import type { Placed } from "../readers/place";
import type { StudioHost } from "./host";

/** A comment, who wrote it and where it goes in the book as it is now. */
export interface PlacedBy extends Placed {
  comment: ReaderComment;
  reader: ReaderFile;
}

export interface ManyContext {
  host: StudioHost;
  title: string;
  /** The start of the name of a file about this book. */
  slug: string;
  /** Whether the license that opens several readers is there. */
  paid: boolean;
  readers: ReaderFile[];
  placed: PlacedBy[];
  /** Whether the author has dealt with a comment. */
  done(p: PlacedBy): boolean;
  /** Draw the comments again, after a filter changed. */
  change(): void;
  save(file: { name: string; mime: string; data: string }): Promise<void>;
}

export class ManyReaders {
  /** What goes above the comments: where readers agree, where they stop, the filters. */
  draw(_ctx: ManyContext): HTMLElement | null {
    return null;
  }

  /** Whether the filters let a comment through. */
  shows(_p: PlacedBy): boolean {
    return true;
  }
}
