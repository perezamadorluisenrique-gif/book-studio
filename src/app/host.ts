// What the studio needs from the app it runs in: the Obsidian plugin or the web app.

import type { VaultSource } from "../engine/book";
import type { DiagramRenderer } from "../engine/diagrams";
import type { FontLoader } from "../engine/fonts";
import type { Layout } from "../engine/layout/index";
import type { Book, SourceRef } from "../engine/model";
import type { HintHost } from "./pro-tip";

export interface BookChoice {
  path: string;
  title: string;
}

/** Small persistent key-value storage; hosts save it however they like. */
export interface Store {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
}

export interface OutputFile {
  name: string;
  mime: string;
  data: Uint8Array | string;
}

export interface Dialog {
  title: string;
  message: string;
  ok: string;
  cancel?: string;
  /** An extra button; resolves to "extra". */
  extra?: string;
}

/** A note as it was read and as it should be. */
export interface NoteEdit {
  path: string;
  from: string;
  to: string;
}

export interface StudioHost {
  kind: "obsidian" | "web";
  /** The open vault or folder, or null before one is chosen. */
  source(): VaultSource | null;
  listBooks(): Promise<BookChoice[]>;
  loadFont: FontLoader;
  /** Sets the pages somewhere other than the page (a web worker), so a long book doesn't freeze it. Rejects when it can't; the studio then does it itself. */
  layout?(book: Book): Promise<Layout>;
  /** Draws ```mermaid blocks as pictures; without it they print as code. */
  diagrams?: DiagramRenderer;
  /** Save an output; resolves to a message saying where, or null if cancelled. */
  save(file: OutputFile): Promise<string | null>;
  store: Store;
  ask(dialog: Dialog): Promise<"ok" | "cancel" | "extra">;
  notify(message: string): void;
  openUrl(url: string): void;
  /** Open a note at a line, where the host can. */
  openSource?(src: SourceRef): void;
  /**
   * Write notes of the open book, all or none: null when one no longer reads as `from`. Resolves to a function that
   * puts them back, which says false when they were edited since. `why` names the version kept from before, where the
   * host keeps versions. Missing where the book is only read.
   */
  writeNotes?(edits: NoteEdit[], why: string): Promise<(() => Promise<boolean>) | null>;
  /** Open the host's license settings. */
  openLicense(): void;
  /** A stable name for a book across sessions, e.g. folder name plus path; defaults to the path. */
  bookKey?(path: string): string;
  /** Where the Pro tips keep when they were last shown and whether they are on; none means no tips. */
  hints?: HintHost;
  /** Fill the empty state shown before a folder or vault has a book. */
  renderEmpty?(container: HTMLElement): void;
}
