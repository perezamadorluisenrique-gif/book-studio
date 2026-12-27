// The free edition has no bilingual editions. The Pro overlay replaces this file.

import type { BookChoice, StudioHost } from "./host";
import type { Built } from "./pipeline";

export interface BilingualContext {
  built: Built;
  kind: StudioHost["kind"];
  books: readonly BookChoice[];
  /** Sets the book note of the translation, as a link; "" for none. */
  pick(translation: string): void;
}

/** The settings bar's choice of a translation to print on the facing pages. */
export function bilingualField(_ctx: BilingualContext): HTMLElement | null {
  return null;
}
