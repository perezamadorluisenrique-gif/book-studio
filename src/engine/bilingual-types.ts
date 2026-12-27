// What the page layout and a bilingual edition ask of each other. Only the shapes: the edition itself is in
// Book Studio Pro.

import type { LoadOptions, VaultSource } from "./book";
import type { FlowBuilder, FlowEnv } from "./layout/blocks";
import type { TocLine } from "./layout/front";
import type { FlowPage, FootnoteSource } from "./layout/paginate";
import type { Book, BookMeta, BookSettings, Chapter, Matter, Note } from "./model";

export type BookLoader = (source: VaultSource, manifestPath: string, overrides: Partial<BookSettings>, opts: LoadOptions) => Promise<Book>;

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
