// The free edition has no back-of-book index and no editions, so "Book details" shows nothing for them.
// The Pro overlay replaces this file.

import type { Project } from "../project/model";

export interface ProDetailsContext {
  /** The project as it is now. */
  current(): Project | null;
  /** The form made a new version of the project. */
  change(next: Project): void;
  /** Says something to screen readers. */
  say(message: string): void;
}

/** The extra groups of the "Book details" form. */
export function proDetailGroups(_ctx: ProDetailsContext): HTMLElement[] {
  return [];
}
