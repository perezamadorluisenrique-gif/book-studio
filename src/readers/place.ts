// Finds the sentence each comment belongs to in the book as it is now. The author keeps writing after sending the
// copy, so a sentence may have moved, changed or gone. Pure.

import { AROUND_MAX, QUOTE_MAX, type ReaderComment } from "./comments";
import type { Sentence } from "./copy";

export interface Placed {
  comment: ReaderComment;
  /** same: the sentence as the reader saw it; edited: it changed since; gone: it is no longer in the book. */
  how: "same" | "edited" | "gone";
  /** The sentence, or for "gone" the one next to where it was (null when nothing around it is left either). */
  at: Sentence | null;
}

/** Only letters and digits, so new quotes, dashes or spacing do not count as a change. */
export function plain(s: string): string {
  const words = s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return words || s.trim();
}

const chapterOf = (sid: string) => Number(sid.split(".")[0]);
const numberOf = (sid: string) => Number(sid.split(".")[1]);

/** Pairs of neighbouring words (or letters, for one word and for scripts without spaces). */
function pairs(s: string): Set<string> {
  const words = s.split(" ");
  const units = words.length > 3 ? words : [...s];
  const out = new Set<string>();
  for (let i = 0; i < units.length; i++) out.add(`${units[i]}\u0001${units[i + 1] ?? ""}`);
  return out;
}

export function placeComments(sentences: Sentence[], comments: ReaderComment[]): Placed[] {
  const keys = sentences.map((s) => plain(s.text.slice(0, QUOTE_MAX)));
  const byKey = new Map<string, number[]>();
  keys.forEach((k, i) => byKey.set(k, [...(byKey.get(k) ?? []), i]));
  // Which sentences have each pair of words, made the first time a sentence is not found as it was.
  let sizes: number[] = [];
  const having = new Map<string, number[]>();
  const index = () => {
    if (sizes.length) return;
    sizes = keys.map((k, i) => {
      const all = pairs(k);
      for (const p of all) {
        const list = having.get(p);
        if (list) list.push(i);
        else having.set(p, [i]);
      }
      return all.size;
    });
  };
  // Neighbours were cut to AROUND_MAX when the comment was made: compare the same cut.
  const starts = sentences.map((s) => plain(s.text.slice(0, AROUND_MAX)));
  const startsAt = new Map<string, number[]>();
  starts.forEach((k, i) => startsAt.set(k, [...(startsAt.get(k) ?? []), i]));

  return comments.map((comment): Placed => {
    const ch = chapterOf(comment.sid);
    const n = numberOf(comment.sid);
    const before = plain(comment.before);
    const after = plain(comment.after);
    /** How well a place fits what was around the sentence. */
    const around = (i: number): number => {
      const s = sentences[i];
      let score = 0;
      if (before && starts[i - 1] === before) score += 4;
      if (after && starts[i + 1] === after) score += 4;
      if (s.chapter === comment.chapter) score += 3;
      if (chapterOf(s.sid) === ch) score += 1;
      return score - Math.min(Math.abs(numberOf(s.sid) - n), 500) / 1000;
    };
    const best = (at: number[]) => at.reduce((a, b) => (around(b) > around(a) ? b : a));

    const same = byKey.get(plain(comment.quote));
    if (same) return { comment, how: "same", at: sentences[best(same)] };

    index();
    const mine = pairs(plain(comment.quote));
    const shared = new Map<number, number>();
    for (const p of mine) for (const i of having.get(p) ?? []) shared.set(i, (shared.get(i) ?? 0) + 1);
    let found = -1;
    let score = 0;
    for (const [i, both] of shared) {
      /** 0 to 1: how much of the two sentences is the same. */
      const like = (2 * both) / (mine.size + sizes[i]);
      const near = around(i);
      // A changed sentence between the same two neighbours needs less in common than one found elsewhere.
      if (like < (near >= 7 ? 0.2 : near >= 4 ? 0.35 : near >= 3 ? 0.5 : 0.7)) continue;
      const total = like * 10 + near;
      if (found < 0 || total > score) {
        found = i;
        score = total;
      }
    }
    if (found >= 0) return { comment, how: "edited", at: sentences[found] };

    const beside = (before && startsAt.get(before)) || (after && startsAt.get(after)) || null;
    return { comment, how: "gone", at: beside ? sentences[best(beside)] : null };
  });
}
