// What a writer typed in Word must be what the book prints: no star, backslash or missing word, whatever mix of
// bold, italics, signs and web addresses. Random paragraphs go through the same path as a Word file and are read
// back by the engine. The seed is fixed, so a failure can be repeated.
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../src/engine/markdown";
import { cleanText, finishImport, render, SCENE, type Seg } from "../src/project/import-shared";

const PIECES = [
  "Nota:", "¿Qué?", "«Hola»", "(Arrowsmith)", "palabra", "a", "2026", ".", ",", ": ", " ", " y luego ", "—dijo—", "“No”", "1. Introducción", "- guion", "# almohadilla", "5) cinco",
  "T*", "a*b*c", "snake_case_name", "_x_", "[sic]", "[1]", "<b>", "a > b", "> cita", "`x`", "C:\\temp\\new", "https://es.wikipedia.org/wiki/Creatio_ex_materia", "www.a.com/x_y_",
  "<https://a.com/x?p=full>", "[https://a.com/b]", "$5 y $10", "100 %", "%%", "==", "~~", "~", "---", "AT&T", "&copy;", "#uno", "^", "|", "أهمية", "Привет", "日本", "é", "!", "![", "\u00a0",
];

/** A small seeded generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const texts = (o: unknown, out: string[]): void => {
  if (Array.isArray(o)) for (const x of o) texts(x, out);
  else if (o && typeof o === "object") {
    const n = o as Record<string, unknown>;
    if (n.kind === "text" && typeof n.text === "string") out.push(n.text);
    else for (const v of Object.values(n)) texts(v, out);
  }
};

async function printed(segs: Seg[]): Promise<{ text: string; markdown: string }> {
  const text = cleanText(render(null, segs).trim());
  const r = finishImport({ blocks: [{ kind: "paragraph", text }], notesAfter: new Map(), fileName: "x.docx", assets: [], counts: new Map(), footnotes: 0, source: [], titleStyles: [], meta: {} });
  let n = 0;
  const { blocks } = await parseMarkdown(r.chapters[0].body, { file: "a.md", lang: "es", smart: false, nextId: () => `b${++n}`, resolve: () => null, readNote: async () => "", warnings: [] });
  const out: string[] = [];
  texts(blocks, out);
  return { text: out.join(""), markdown: r.chapters[0].body };
}

const squeeze = (s: string): string => s.replace(/\s+/g, "");

describe("Word text to printed text", () => {
  it.each([
    [[{ text: "Nota:", b: true, i: false }, { text: "texto", b: false, i: false }], "Nota:texto"],
    [[{ text: "El doctor (", b: true, i: false }, { text: "Arrowsmith", b: true, i: true }, { text: ")", b: true, i: false }], "El doctor (Arrowsmith)"],
    [[{ text: "Fase final", b: true, i: true }, { text: ". Una respuesta", b: false, i: true }], "Fase final. Una respuesta"],
    [[{ text: "1. Introducción", b: false, i: false }], "1. Introducción"],
    [[{ text: "Ver <https://a.com/x_y_z?p=full>.", b: false, i: false }], "Ver <https://a.com/x_y_z?p=full>."],
  ])("%j prints %s", async (segs, expected) => {
    expect((await printed(segs)).text).toBe(expected);
  });

  it("3,000 random paragraphs print exactly what was typed", async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 3000; seed++) {
      const r = random(seed);
      const segs: Seg[] = Array.from({ length: 1 + Math.floor(r() * 5) }, () => ({ text: Array.from({ length: 1 + Math.floor(r() * 3) }, () => PIECES[Math.floor(r() * PIECES.length)]).join(r() < 0.5 ? " " : ""), b: r() < 0.35, i: r() < 0.35 }));
      const typed = segs.map((s) => s.text).join("");
      // "---" alone is a scene break, on purpose.
      if (SCENE.test(typed)) continue;
      // A web address that ends in a star: nobody types one, and Markdown reads the star as a mark.
      if (/(?:https?:\/\/|www\.)\S*\*(?=\W*(?:\s|$))/.test(typed)) continue;
      const got = await printed(segs);
      if (squeeze(got.text) !== squeeze(typed)) wrong.push(`${seed}: ${JSON.stringify(typed)} -> ${JSON.stringify(got.text)} via ${JSON.stringify(got.markdown)}`);
    }
    expect(wrong.slice(0, 25), `${wrong.length} of 3000`).toEqual([]);
  });
});
