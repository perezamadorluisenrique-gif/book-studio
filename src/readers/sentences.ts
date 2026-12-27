// Cuts a paragraph into sentences: the unit a beta reader taps to comment. Pure; the author's side and the
// readers' copy use the same cut, so a comment finds its sentence again.

export interface Span {
  start: number;
  end: number;
}

interface SegmenterLike {
  segment(text: string): Iterable<{ index: number; segment: string }>;
}
type SegmenterCtor = new (lang: string | undefined, o: { granularity: "sentence" }) => SegmenterLike;

// A full stop after one of these, or after a single initial, does not end a sentence.
const SHORT = /(?:^|[\s([“"'‘«¿¡—–-])(?:Mr|Mrs|Ms|Dr|Drs|Prof|St|Sr|Sra|Srta|Dra|Jr|Ud|Uds|Vd|Vds|D|Dña|Mme|Mlle|Hr|Fr|Nr|Bd|vs|etc|cf|p|pp|vol|fig|No|núm|pág|z\.\s?B|e\.\s?g|i\.\s?e|a\.\s?m|p\.\s?m|\p{Lu})\.\s*$/u;
/** "she said" after “Stop!” belongs to the sentence before it; so does "—dijo ella". */
const GOES_ON = /^[\s—–-]*\p{Ll}/u;
const HAS_WORD = /[\p{L}\p{N}]/u;

/** Sentence ends by punctuation alone. */
function rough(text: string): number[] {
  const cuts: number[] = [];
  const re = /[.!?…]+["'”’»)\]]*\s+|[。！？]+[”’」』）]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) cuts.push(m.index + m[0].length);
  return cuts;
}

/** The sentences of `text`, without the spaces around them. Together they hold every word. */
export function sentencesOf(text: string, lang?: string): Span[] {
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  // The browser does not cut before a dialogue dash ("Calló. —¿Quién es?"), so the plain rule always adds its own.
  let cuts = rough(text);
  try {
    if (Segmenter) cuts = [...new Set([...cuts, ...[...new Segmenter(lang, { granularity: "sentence" }).segment(text)].map((s) => s.index)])].filter((i) => i > 0).sort((x, y) => x - y);
  } catch {
    // A language code the browser does not take.
  }
  const out: Span[] = [];
  let from = 0;
  const push = (end: number) => {
    const piece = text.slice(from, end);
    const start = from + (piece.length - piece.trimStart().length);
    const stop = from + piece.trimEnd().length;
    if (stop > start) out.push({ start, end: stop });
    from = end;
  };
  for (const cut of cuts) {
    const before = text.slice(from, cut);
    const after = text.slice(cut);
    if (SHORT.test(before) || GOES_ON.test(after) || !HAS_WORD.test(before) || !HAS_WORD.test(after)) continue;
    push(cut);
  }
  push(text.length);
  return out;
}
