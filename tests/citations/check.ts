import { expect, it } from "vitest";
import { parseBibtex, processCitations, type CitationStyle, type CiteLang, type Run } from "../../src/engine/citations";

export interface Case {
  /** Where the expected text was published. */
  from: string;
  /** What differs from the published text, and why. */
  note?: string;
  bib: string;
  /** `*italic*`; one line per entry. */
  out: string;
  /** Two works that only make sense together (a, b). */
  pair?: true;
}

/** Runs as text, italics between asterisks. */
export function show(runs: Run[]): string {
  let out = "";
  let on = false;
  for (const r of runs) {
    if (!!r.italic !== on) {
      out += "*";
      on = !on;
    }
    out += r.sup ? `<sup>${r.text}</sup>` : r.sub ? `<sub>${r.text}</sub>` : r.text;
  }
  return out + (on ? "*" : "");
}

export function runCases(cases: Case[], style: CitationStyle, lang: CiteLang): void {
  it("has at least 25 references", () => {
    expect(cases.reduce((n, c) => n + (c.pair ? 2 : 1), 0)).toBeGreaterThanOrEqual(25);
  });
  it.each(cases.map((c) => [c.out.slice(0, 60), c] as const))("%s", (_name, c) => {
    const library = parseBibtex(c.bib);
    expect(library.problems).toEqual([]);
    const { entries } = processCitations([], library, { style, lang, nocite: ["*"] });
    expect(entries.map((e) => show(e.runs).replace(/^\d+\. /, "")).join("\n")).toBe(c.out);
  });
}
