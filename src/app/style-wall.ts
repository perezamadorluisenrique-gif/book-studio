// The free edition has no style wall. The Pro overlay replaces this file.

import type { Built } from "./pipeline";
import type { FontSet } from "../engine/fonts";
import type { Plan } from "../engine/entitlements";

export interface StyleWallContext {
  /** The studio's own element; the wall opens inside it so it keeps the studio's colours. */
  root: HTMLElement;
  built(): Built | null;
  fonts(): Promise<FontSet>;
  plan(): Plan;
  pick(theme: string): void;
}

export function styleWallButton(_ctx: StyleWallContext): HTMLElement | null {
  return null;
}

export function openStyleWall(_ctx: StyleWallContext): () => void {
  return () => {};
}
