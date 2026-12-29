// Turning the notes of a Longform project into the chapter texts of a book kept in the browser, where each
// chapter is one piece of Markdown.

import { splitFrontmatter } from "../engine/markdown";

const NOTE_DEF = /^ {0,3}\[\^([^\]\s]+)\]:/;

/**
 * For each line, whether it starts inside a fenced code block or a comment (`%%` or `<!-- -->`), and what is
 * still open at the end. Marks inside `code` are only text.
 */
function scan(lines: string[]): { hidden: boolean[]; close: string | null } {
  let fence: string | null = null;
  let comment: "%%" | "-->" | null = null;
  const hidden = lines.map((l) => {
    if (fence) {
      const m = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(l);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      return true;
    }
    const started = comment !== null;
    const m = started ? null : /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (m) {
      fence = m[1];
      return true;
    }
    for (const [mark] of l.replace(/(`+)(?:(?!\1).)+\1/g, "").matchAll(/%%|<!--|-->/g)) {
      if (comment) {
        if (mark === comment) comment = null;
      } else if (mark === "%%") comment = "%%";
      else if (mark === "<!--") comment = "-->";
    }
    return started;
  });
  return { hidden, close: fence ?? comment };
}

/** A note's text without its front matter, with what it leaves open closed so it cannot swallow the next one. */
function closed(note: string): string {
  const lines = splitFrontmatter(note).body.replace(/^\n+/, "").replace(/\s+$/, "").split("\n");
  const { close } = scan(lines);
  if (close) lines.push(close);
  return lines.join("\n");
}

/** Give a footnote a name of its own when an earlier scene already used it. */
function ownNotes(body: string, used: Set<string>, scene: number): string {
  const names = body.split("\n").flatMap((l) => NOTE_DEF.exec(l)?.[1] ?? []);
  for (const id of new Set(names)) {
    let name = id;
    for (let n = 0; used.has(name.toLowerCase()); n++) name = `s${scene}-${id}${n ? `-${n}` : ""}`;
    used.add(name.toLowerCase());
    if (name !== id) body = body.split(`[^${id}]`).join(`[^${name}]`);
  }
  return body;
}

/** The scenes of one chapter as one text, with a scene break between them. Empty ones add nothing. */
export function joinScenes(notes: string[]): string {
  const used = new Set<string>();
  return notes
    .map((n, i) => ownNotes(closed(n), used, i))
    .filter((t) => t.trim())
    .join("\n\n* * *\n\n");
}

export interface Piece {
  /** Absent for the text before the first heading. */
  title?: string;
  body: string;
}

/** A note cut at its level-1 headings, each piece with the footnotes it calls. Null with fewer than two. */
export function splitHeadings(note: string): Piece[] | null {
  const lines = splitFrontmatter(note).body.split("\n");
  const { hidden } = scan(lines);
  const cuts = lines.flatMap((l, i) => {
    const m = hidden[i] ? null : /^#[ \t]+(.+?)[ \t#]*$/.exec(l);
    return m ? [{ at: i, title: m[1] }] : [];
  });
  if (cuts.length < 2) return null;

  // Footnote definitions are usually at the end of the note: take them out and give each piece its own.
  const defs = new Map<string, string[]>();
  let def: string[] | null = null;
  const kept = lines.map((l, i) => {
    const m = hidden[i] ? null : NOTE_DEF.exec(l);
    if (m) defs.set(m[1], (def = [l]));
    // A definition goes on over indented lines, also after a blank one.
    else if (def && (/^(\s{2,}|\t)\S/.test(l) || (!l.trim() && /^(\s{2,}|\t)\S/.test(lines.slice(i + 1).find((x) => x.trim()) ?? "")))) def.push(l);
    else {
      def = null;
      return l;
    }
    return null;
  });
  const piece = (from: number, to: number, title?: string): Piece => {
    const body = kept.slice(from, to).filter((l): l is string => l !== null).join("\n").replace(/^\s*\n/, "").replace(/\s+$/, "");
    const own = [...defs].filter(([id]) => body.includes(`[^${id}]`)).map(([, d]) => d.join("\n"));
    return { ...(title ? { title } : {}), body: own.length ? `${body}\n\n${own.join("\n")}` : body };
  };
  const out = cuts.map((c, n) => piece(c.at + 1, cuts[n + 1]?.at ?? lines.length, c.title));
  const intro = piece(0, cuts[0].at);
  return intro.body.trim() ? [intro, ...out] : out;
}
