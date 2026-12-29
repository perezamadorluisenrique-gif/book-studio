// Under what name the app keeps what belongs to one book project: its readers' comments and its preview choices.
// Up to 0.11.0 the name carried the book note's file name, which comes from the title, so a new title left both
// behind. Now it is the project's id alone, and what was left under an old name is brought together here.

export const projectKey = (id: string): string => `project:${id}`;

type Data = Record<string, unknown>;
type Fields = Record<string, unknown>;

const object = (v: unknown): Fields => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Fields) : {});
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The same person's comments, kept twice: the newer file counts. */
function mergeReaders(older: unknown[], newer: unknown[]): unknown[] {
  const who = (r: unknown) => String(object(object(r).reader).id);
  const all = new Map(older.map((r) => [who(r), r]));
  for (const r of newer) {
    const before = all.get(who(r));
    if (!before || Number(object(r).at) >= Number(object(before).at)) all.set(who(r), r);
  }
  return [...all.values()];
}

/** Two records of one book's readers as one. Every copy's id is remembered, so its comments are still recognised. */
export function mergeKept(older: Fields, newer: Fields): Fields {
  const written = Object.fromEntries(Object.entries(newer).filter(([, v]) => v !== undefined && v !== ""));
  const id = text(newer.id) || text(older.id);
  const also = [...new Set([older.id, ...list(older.also), ...list(newer.also)])].filter((o) => o && o !== id);
  return {
    ...older,
    ...written,
    id,
    ...(also.length ? { also } : {}),
    readers: mergeReaders(list(older.readers), list(newer.readers)),
    done: [...new Set([...list(older.done), ...list(newer.done)])],
  };
}

/**
 * The changes to make to the app's settings so that everything kept for project `id` is under its own name.
 * `bookPath` is the book note's name now: what is kept under it wins over what older titles left. An entry to
 * remove has the value `undefined`. Empty when there is nothing to move.
 */
export function adoptOldKeys(data: Data, id: string, bookPath: string): [string, unknown][] {
  const changes: [string, unknown][] = [];
  for (const kind of ["settings", "readers"] as const) {
    const key = `${kind}:${projectKey(id)}`;
    const current = `${key}/${bookPath}`;
    const old = Object.keys(data).filter((k) => k.startsWith(`${key}/`));
    if (!old.length) continue;
    // Lowest first: older titles in the order they were used, then today's title, then what is already in place.
    const from = [...old.filter((k) => k !== current), ...old.filter((k) => k === current), ...(key in data ? [key] : [])];
    const all = from.map((k) => object(data[k]));
    changes.push([key, kind === "readers" ? all.reduce(mergeKept) : Object.assign({}, ...all)]);
    for (const k of old) changes.push([k, undefined]);
  }
  return changes;
}
