import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBook } from "../src/app/pipeline";
import { writeEpub } from "../src/engine/epub";
import { epubBlockers, printBlockers } from "../src/engine/entitlements";
import type { FontSet } from "../src/engine/fonts";
import type { Layout, TextDraw } from "../src/engine/layout/types";
import { testFonts } from "./helpers/fonts";
import { memVault } from "./helpers/memVault";

let fonts: FontSet;
beforeAll(async () => {
  fonts = await testFonts();
});

const filler = "The keeper climbed the stairs, as he had every night for forty years, and found the lamp already lit. ";

function book(opts: { notes: number; footnotes?: string; longNote?: boolean }) {
  const paras: string[] = [];
  const defs: string[] = [];
  for (let n = 1; n <= opts.notes; n++) {
    paras.push(`${filler.repeat(3)}A claim${"[^" + n + "]"} that needs a source. ${filler.repeat(2)}`);
    defs.push(`[^${n}]: ${opts.longNote && n === 2 ? "Verylongnote ".repeat(400) : `Source number NOTEWORD${n} for the claim above, with a few more words to take a line or two.`}`);
  }
  return memVault({
    "Book.md": `---\nbook: true\ntitle: Notes\nauthor: Ada Writer\n${opts.footnotes ? `footnotes: ${opts.footnotes}\n` : ""}---\n## Chapters\n1. [[One]]\n2. [[Two]]\n`,
    "One.md": `# One\n\n${paras.join("\n\n")}\n\n${defs.join("\n")}\n`,
    "Two.md": `# Two\n\n${paras.slice(0, 3).join("\n\n")}\n\n${defs.slice(0, 3).join("\n")}\n`,
  });
}

const text = (l: Layout, i: number) => l.pages[i].draws.filter((d): d is TextDraw => d.kind === "text").map((d) => d.text).join(" ");

describe("footnotes at the foot of the page", () => {
  it("keeps endnotes by default", async () => {
    const b = await buildBook(book({ notes: 4 }), "Book.md", fonts);
    expect(b.book.settings.footnotes).toBe("end");
    expect(b.layout.toc.map((t) => t.title)).toContain("Notes");
  });

  it("puts every note on the page that calls it, below the text, and drops the endnotes chapter", async () => {
    const b = await buildBook(book({ notes: 12, footnotes: "page" }), "Book.md", fonts);
    const { layout } = b;
    expect(layout.toc.map((t) => t.title)).not.toContain("Notes");
    expect(layout.warnings.filter((w) => w.severity === "warning")).toEqual([]);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      // Chapter One's note n and Chapter Two's (n ≤ 3) both say NOTEWORDn.
      const pages = layout.pages.map((_, i) => i).filter((i) => new RegExp(`NOTEWORD${n}\\b`).test(text(layout, i)));
      expect(pages.length, `note ${n}`).toBe(n <= 3 ? 2 : 1);
    }
    const cap = layout.heightPt - layout.margins.top - layout.margins.bottom;
    for (const page of layout.pages) {
      const marker = page.draws.find((d): d is TextDraw => d.kind === "text" && /NOTEWORD/.test(d.text));
      if (!marker) continue;
      // The note sits in the lower part of the text block, under a rule, and never past its end.
      const rule = page.draws.find((d) => d.kind === "rule" && d.x2 - d.x1 < 200 && d.y1 > cap * 0.3);
      expect(rule, `page ${page.folio}`).toBeDefined();
      for (const d of page.draws) if (d.kind === "text" && !/^\d+$/.test(d.text)) expect(d.y).toBeLessThanOrEqual(layout.heightPt - layout.margins.bottom + 12);
    }
  });

  it("loses no body line to the footnotes", async () => {
    const withNotes = await buildBook(book({ notes: 12, footnotes: "page" }), "Book.md", fonts);
    const bodyText = (l: Layout) => l.pages.map((_, i) => text(l, i)).join(" ").replace(/\s+/g, " ");
    // Every sentence of filler text occurs in the output the same number of times as in the endnote layout.
    const plain = await buildBook(book({ notes: 12 }), "Book.md", fonts);
    const count = (s: string) => (s.match(/found the lamp already/g) ?? []).length;
    expect(count(bodyText(withNotes.layout))).toBe(count(bodyText(plain.layout)));
    expect(withNotes.layout.pages.length).toBeGreaterThanOrEqual(plain.layout.pages.length - 3);
  });

  it("cuts a note longer than half a page and says so", async () => {
    const b = await buildBook(book({ notes: 3, footnotes: "page", longNote: true }), "Book.md", fonts);
    expect(b.layout.warnings.some((w) => /longer than half a page/.test(w.message))).toBe(true);
  });

  it("is free, for print only", () => {
    expect(printBlockers("free", { theme: "classic", trim: "6x9", footnotes: "page" })).toEqual([]);
    expect(printBlockers("free", { theme: "classic", trim: "6x9", footnotes: "end" })).toEqual([]);
    expect(printBlockers("pro", { theme: "classic", trim: "6x9", footnotes: "page" })).toEqual([]);
    expect(epubBlockers("free", { theme: "classic" })).toEqual([]);
  });
});

/** An academic chapter as reported in book-studio#97: runs of calls, and the same notes called again pages later. */
function academic(footnotes: string, extra = "", words = 5) {
  const far = Array.from({ length: 14 }, () => filler.repeat(words)).join("\n\n");
  const defs = (c: string) => [6, 8, 14, 19].map((n) => `[^${n}]: Source ${c}WORD${n}, a review of the field, https://www.example.org/publication/${n}`).join("\n");
  const chapter = (c: string) => `# ${c}\n\nSoft Systems Methodology (SSM) [^6][^8][^14][^19]. ${filler}\n\n${far}\n\nAnd again among stakeholders [^6][^8].\n\n${defs(c)}\n`;
  return memVault({
    "Book.md": `---\nbook: true\ntitle: Notes\nauthor: Ada Writer\nfootnotes: ${footnotes}\n${extra}---\n## Chapters\n1. [[One]]\n2. [[Two]]\n`,
    "One.md": chapter("One"),
    "Two.md": chapter("Two"),
  });
}

const pagesWith = (l: Layout, word: RegExp) => l.pages.map((_, i) => i).filter((i) => word.test(text(l, i)));

describe("academic footnotes (book-studio#97)", () => {
  it("sets the notes smaller than the text, wherever they go", async () => {
    for (const [extra, least, most] of [["", 1.5, 2.5], ["font-size: 9\n", 1, 2], ["easy-read: true\n", 1.5, 2.5], ["theme: large-print\n", 1, 2]] as const) {
      for (const place of ["end", "chapter", "page"]) {
        const { layout } = await buildBook(academic(place, extra), "Book.md", fonts);
        const all = layout.pages.flatMap((p) => p.draws.filter((d): d is TextDraw => d.kind === "text"));
        const body = all.find((d) => /keeper/.test(d.text))!;
        const note = all.find((d) => /OneWORD8/.test(d.text))!;
        expect(body.size - note.size, `${place} ${extra}`).toBeGreaterThanOrEqual(least);
        expect(body.size - note.size, `${place} ${extra}`).toBeLessThanOrEqual(most);
        expect(note.size).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it("keeps calls side by side apart", async () => {
    const b = await buildBook(academic("page"), "Book.md", fonts);
    const first = pagesWith(b.layout, /Methodology/)[0];
    expect(text(b.layout, first)).toContain("1,2,3,4");
    expect(text(b.layout, first)).not.toContain("1234");
  });

  it("prints a repeated note once with page, and on each page with every-page", async () => {
    const once = (await buildBook(academic("page"), "Book.md", fonts)).layout;
    const every = (await buildBook(academic("every-page"), "Book.md", fonts)).layout;
    const call = pagesWith(once, /among stakeholders/)[0];
    expect(call).toBeGreaterThan(pagesWith(once, /Methodology/)[0]);
    expect(pagesWith(once, /OneWORD6/)).toEqual([pagesWith(once, /Methodology/)[0]]);
    expect(text(once, call)).toMatch(/1,2/);
    expect(pagesWith(every, /OneWORD6/)).toHaveLength(2);
    // Each chapter prints its own.
    expect(pagesWith(once, /TwoWORD6/)).toHaveLength(1);
  });

  it("puts the notes at the end of each chapter", async () => {
    const b = await buildBook(academic("chapter"), "Book.md", fonts);
    const { layout } = b;
    expect(layout.toc.map((t) => t.title)).toEqual(["1. One", "2. Two"]);
    const last = (id: string) => layout.pages.filter((p) => p.chapterId === id).pop()!.index;
    const [one, two] = b.book.chapters;
    expect(pagesWith(layout, /OneWORD19/)).toEqual([last(one.id)]);
    expect(pagesWith(layout, /TwoWORD19/)).toEqual([last(two.id)]);

    const zip = await JSZip.loadAsync(await writeEpub(b.book, { accessiblePack: true, layout }));
    expect(zip.file("EPUB/text/notes.xhtml")).toBeNull();
    const doc = await zip.file(`EPUB/text/${one.id}.xhtml`)!.async("string");
    expect(doc).toMatch(/<section [^>]*role="doc-endnotes"/);
    for (const n of one.notes) {
      expect(doc).toContain(`href="#${n.id}"`);
      expect(doc).toContain(`<li id="${n.id}"`);
      expect(doc).toContain(`href="#${n.id}-ref"`);
    }
  });

  it("separates the calls and shrinks the notes in the EPUB", async () => {
    const b = await buildBook(academic("page"), "Book.md", fonts);
    const zip = await JSZip.loadAsync(await writeEpub(b.book, { accessiblePack: false }));
    const doc = await zip.file(`EPUB/text/${b.book.chapters[0].id}.xhtml`)!.async("string");
    expect(doc.replace(/<\/?a[^>]*>/g, "")).toContain("<sup>1</sup><sup>,</sup><sup>2</sup><sup>,</sup><sup>3</sup>");
    expect(await zip.file("EPUB/css/book.css")!.async("string")).toMatch(/\.notes > section > ol[^{]*\{ font-size: 0\.8/);
  });
});

describe("Roman numbers in the contents (book-studio#100)", () => {
  it("never runs a number into the title", async () => {
    const files: Record<string, string> = {};
    const list: string[] = [];
    for (let n = 1; n <= 88; n++) {
      files[`C${n}.md`] = `# Title of chapter ${n}\n\nText.\n`;
      list.push(`${n}. [[C${n}]]`);
    }
    const { layout } = await buildBook(memVault({ "Book.md": `---\nbook: true\ntitle: Many\nauthor: Ada Writer\ntheme: textbook\n---\n## Chapters\n${list.join("\n")}\n`, ...files }), "Book.md", fonts);
    let seen = 0;
    for (const p of layout.pages.filter((x) => x.role === "toc")) {
      const draws = p.draws.filter((d): d is TextDraw => d.kind === "text");
      for (const d of draws.filter((x) => /^[IVXL]+$/.test(x.text))) {
        const title = draws.filter((x) => x.y === d.y && /Title/.test(x.text))[0];
        if (!title) continue;
        seen++;
        expect(d.x + fonts.width(d.face, d.text, d.size, d.tracking ?? 0), d.text).toBeLessThan(title.x - 2);
      }
    }
    expect(seen).toBe(88);
  });
});
