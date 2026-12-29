// What the app keeps for a book is stored under the path of its book note. In Obsidian that path changes when the
// note, or a folder above it, is renamed or moved; everything kept under the old one has to follow.

import { mergeKept } from "../web/book-keys";

/** Where `path` is after `from` became `to`, or null when the rename did not touch it. */
export function renamedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;
}

type Data = Record<string, unknown>;

const object = (v: unknown): Data => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Data) : {});

/** Kinds of record kept per book: preview choices, beta readers, Word changes turned down (Pro). */
const PER_BOOK = /^(settings|readers|word):(.*)$/s;

/** What was already under the new name, together with what moves there; the moved book's own values win. */
function together(kind: string, there: unknown, moved: unknown): unknown {
  if (there === undefined) return moved;
  if (kind === "readers") return mergeKept(object(there), object(moved));
  if (Array.isArray(there) && Array.isArray(moved)) return [...new Set([...(there as unknown[]), ...(moved as unknown[])])];
  return { ...object(there), ...object(moved) };
}

/** The changes to make to the settings after a rename. An entry to remove has the value `undefined`. */
export function movedKeys(data: Data, from: string, to: string): [string, unknown][] {
  const changes: [string, unknown][] = [];
  for (const [key, value] of Object.entries(data)) {
    const [, kind, path] = PER_BOOK.exec(key) ?? [];
    const next = kind ? renamedPath(path, from, to) : null;
    if (next === null || next === path) continue;
    changes.push([`${kind}:${next}`, together(kind, data[`${kind}:${next}`], value)], [key, undefined]);
  }
  const last = typeof data.lastBook === "string" ? renamedPath(data.lastBook, from, to) : null;
  if (last !== null) changes.push(["lastBook", last]);
  return changes;
}
