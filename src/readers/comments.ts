// What a beta reader sends back: a plain text file a person can read, with the same comments in a block at the end
// that Book Studio reads. Pure. The file comes from someone else, so every field is checked on the way in.

export type Tag = "love" | "confusing" | "slow" | "typo";
export const TAGS: readonly Tag[] = ["love", "confusing", "slow", "typo"];

export interface ReaderComment {
  /** The sentence in the copy the reader had: chapter index and sentence number, "3.12". */
  sid: string;
  /** The chapter's title in that copy. */
  chapter: string;
  /** The sentence itself (cut at QUOTE_MAX) and the ones around it: how it is found in a later draft. */
  quote: string;
  before: string;
  after: string;
  tag?: Tag;
  text: string;
}

export interface ReaderFile {
  v: 1;
  /** The book's id (the same in every copy made from it) and the id of the copy. */
  book: string;
  copy: string;
  title: string;
  reader: { id: string; name: string };
  /** When the file was made (milliseconds since 1970). */
  at: number;
  /** Chapters in the copy, and the indexes of the ones read to the end. */
  chapters: string[];
  reached: number[];
  comments: ReaderComment[];
  answers: { q: string; a: string }[];
}

export const QUOTE_MAX = 400;
export const AROUND_MAX = 80;
const TEXT_MAX = 5000;
const LIST_MAX = 5000;

// ── Writing ──

/** The words of the file, in the reader's language. */
export interface FileWords {
  /** "Comments on “{title}” by {name}" */
  heading: string;
  keep: string;
  tags: Record<Tag, string>;
}

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (all, k: string) => v[k] ?? all);

export function writeReaderFile(f: ReaderFile, words: FileWords): string {
  const lines = [fill(words.heading, { title: f.title, name: f.reader.name }), ""];
  let chapter = "";
  for (const c of f.comments) {
    if (c.chapter !== chapter) lines.push("", (chapter = c.chapter), "");
    lines.push(`“${c.quote}”`, `   → ${[c.tag && words.tags[c.tag], c.text.replace(/\n/g, "\n     ")].filter(Boolean).join(": ")}`, "");
  }
  for (const { q, a } of f.answers) lines.push("", q, `   → ${a.replace(/\n/g, "\n     ")}`);
  return `${lines.join("\n").trimEnd()}\n\n\n----- ${words.keep} -----\n${pack(f)}\n-----\n`;
}

/** "BS1.<checksum>.<base64>." in short lines, so mail and chat apps leave it alone. */
function pack(f: ReaderFile): string {
  const bytes = new TextEncoder().encode(JSON.stringify(f));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const all = `BS1.${checksum(bytes)}.${btoa(bin)}.`;
  return (all.match(/.{1,64}/g) ?? []).join("\n");
}

/** CRC-32 in hex: tells a file that arrived whole from one cut on the way. */
export function checksum(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

// ── Reading ──

export type ReadResult = { ok: true; file: ReaderFile } | { ok: false; why: "none" | "damaged" | "newer" | "copy" };

/** Read a reader's file, or the same text pasted from a message (quoted, wrapped or not). */
export function readReaderFile(text: string): ReadResult {
  if (/<script[^>]+id="bs-copy"/.test(text)) return { ok: false, why: "copy" };
  const flat = text.replace(/[\s>\u200b\ufeff]+/g, "");
  const m = /BS(\d+)\.([0-9a-f]{8})\.([A-Za-z0-9+/]*=*)(\.)?/.exec(flat);
  if (!m) return { ok: false, why: "none" };
  if (m[1] !== "1") return { ok: false, why: "newer" };
  try {
    const bytes = Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0));
    if (checksum(bytes) !== m[2]) return { ok: false, why: "damaged" };
    const file = clean(JSON.parse(new TextDecoder().decode(bytes)));
    return file ? { ok: true, file } : { ok: false, why: "damaged" };
  } catch {
    return { ok: false, why: "damaged" };
  }
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, LIST_MAX) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** The file with only the fields and types it should have, or null when it is not one. */
export function clean(raw: unknown): ReaderFile | null {
  const r = obj(raw);
  const reader = obj(r.reader);
  const id = str(reader.id, 80);
  if (r.v !== 1 || !id) return null;
  const chapters = list(r.chapters).map((c) => str(c, 300));
  return {
    v: 1,
    book: str(r.book, 80),
    copy: str(r.copy, 80),
    title: str(r.title, 300),
    reader: { id, name: str(reader.name, 80).trim() || "?" },
    at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : 0,
    chapters,
    reached: [...new Set(list(r.reached).filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < chapters.length))],
    comments: list(r.comments)
      .map(obj)
      .map((c): ReaderComment => {
        const tag = TAGS.find((t) => t === c.tag);
        return { sid: str(c.sid, 20), chapter: str(c.chapter, 300), quote: str(c.quote, QUOTE_MAX), before: str(c.before, AROUND_MAX), after: str(c.after, AROUND_MAX), text: str(c.text, TEXT_MAX), ...(tag ? { tag } : {}) };
      })
      .filter((c) => c.quote && (c.text || c.tag)),
    answers: list(r.answers)
      .map(obj)
      .map((a) => ({ q: str(a.q, 500), a: str(a.a, TEXT_MAX) }))
      .filter((a) => a.a),
  };
}
