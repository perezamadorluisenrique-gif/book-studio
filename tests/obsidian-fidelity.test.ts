/// <reference types="node" />
// What an author sees in Obsidian should print the same (book-studio#93): links to a heading keep the heading,
// long URLs stay inside the margins, and an image width set in Obsidian keeps its share of the line.
import { crc32, deflateSync } from "node:zlib";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBook } from "../src/app/pipeline";
import { writeEpub } from "../src/engine/epub";
import type { FontSet } from "../src/engine/fonts";
import { OBSIDIAN_LINE_PX, codeCut } from "../src/engine/layout/blocks";
import type { LayoutPage } from "../src/engine/layout/types";
import { imageAlias, wikilinkText } from "../src/engine/markdown";
import { testFonts } from "./helpers/fonts";
import { memVault } from "./helpers/memVault";

let fonts: FontSet;
beforeAll(async () => {
  fonts = await testFonts();
});

function png(width: number, height: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0x80);
  row[0] = 0;
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

function book(chapter: string, extra: Record<string, string | Uint8Array> = {}) {
  return memVault({
    "Book.md": "---\nbook: true\ntitle: Fidelity\nauthor: Ada Writer\n---\n## Chapters\n1. [[One]]\n",
    "One.md": `# One\n\n${chapter}\n`,
    ...extra,
  });
}

/** The printed lines of the body pages, left to right, as plain text without the spaces (they are gaps, not glyphs). */
function lines(pages: LayoutPage[]): string[] {
  const out: string[] = [];
  for (const p of pages) {
    const rows = new Map<number, { x: number; text: string }[]>();
    for (const d of p.draws) {
      if (d.kind !== "text") continue;
      const y = Math.round(d.y * 10);
      rows.set(y, [...(rows.get(y) ?? []), { x: d.x, text: d.text }]);
    }
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      out.push(
        rows
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((r) => r.text)
          .join(""),
      );
    }
  }
  return out;
}

describe("links to a heading", () => {
  it("show the note and the heading the way Obsidian does", () => {
    expect(wikilinkText("Second Method#Deep Dive - Ross Ashby")).toBe("Second Method > Deep Dive - Ross Ashby");
    expect(wikilinkText("Notes/Note.md#Part#Sub")).toBe("Note > Part > Sub");
    expect(wikilinkText("#Local heading")).toBe("Local heading");
    expect(wikilinkText("Note#^block-1")).toBe("Note");
    expect(wikilinkText("Note#Heading", " Shown ")).toBe("Shown");
    expect(wikilinkText("Note#Heading\\", "alias in a table")).toBe("alias in a table");
    expect(wikilinkText("Plain")).toBe("Plain");
  });

  it("keep the heading in a table cell, so links to different parts of one note stay different", async () => {
    const table = "| Tag | References |\n| -- | -- |\n| #authors/ashby | [[Second Method#Deep Dive - Ross Ashby]], [[Second Method#The Second Method of Science]] |\n| alias | [[Second Method#Deep Dive\\|the deep dive]] |";
    const built = await buildBook(book(table), "Book.md", fonts);
    const text = lines(built.layout.pages).join("");
    expect(text).toContain("SecondMethod>DeepDive-RossAshby");
    expect(text).toContain("SecondMethod>TheSecondMethodofScience");
    expect(text).toContain("thedeepdive");
  });
});

describe("long URLs", () => {
  const refs = [
    "1. ResearchGate, [https://www.researchgate.net/publication/335884269_Biosemiosis_and_Causation_Defending_Biosemiotics_Through_Rosen's_Theoretical_Biology_or_Integrating_Biosemiotics_and_Anticipatory_Systems_Theory](https://www.google.com/url?sa=E&q=https%3A%2F%2Fwww.researchgate.net)",
    "2. A bare URL: https://www.researchgate.net/publication/292255282_The_Re-Emergence_of_Emergence_The_Emergentist_Hypothesis_from_Science_to_Religion",
    "3. Scribd, [https://www.scribd.com/document/27596840/Systemics-an-Introduction-by-Umberta-Telfener-and-Luca-Casadio](https://www.scribd.com/document/27596840)",
    "4. A token with no breaks at all: https://example.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  ].join("\n");

  it("never run into the margin, in a list, a paragraph or a table", async () => {
    const para = "See https://www.researchgate.net/publication/292255282_The_Re-Emergence_of_Emergence_The_Emergentist_Hypothesis_from_Science_to_Religion for more.";
    const table = "| Source | Link |\n| -- | -- |\n| One | https://www.researchgate.net/publication/335884269_Biosemiosis_and_Causation_Defending_Biosemiotics_Through_Rosen |";
    const built = await buildBook(book(`${refs}\n\n${para}\n\n${table}`), "Book.md", fonts);
    expect(built.layout.warnings.filter((w) => /too long|overlap/i.test(w.message))).toEqual([]);
  });

  it("break after a slash or before punctuation, not inside a word, when they can", async () => {
    const built = await buildBook(book(refs), "Book.md", fonts);
    const printed = lines(built.layout.pages);
    const url = printed.filter((l) => /researchgate|scribd|Emergence|Biosemio|Systemics|Telfener/.test(l));
    expect(url.length).toBeGreaterThan(3);
    // Each break inside an address falls after "/" or before "_", "-", "." and the like: no line ends in the
    // middle of a run of letters that the next line carries on.
    for (let i = 0; i < printed.length - 1; i++) {
      const end = printed[i];
      const next = printed[i + 1];
      if (!/https?:\/\/\S*$/.test(end) && !url.includes(end)) continue;
      if (/\/$|,$/.test(end) || /^[_.\-?#&=]/.test(next) || /^\d+\./.test(next)) continue;
      if (/a{10,}$/.test(end)) continue; // the address with no break in it may break anywhere
      throw new Error(`URL broken inside a word: "${end}" | "${next}"`);
    }
    // No hyphen is added to an address.
    expect(printed.some((l) => /researchgate\S*-$/.test(l))).toBe(false);
  });
});

describe("image sizes set in Obsidian", () => {
  it("read the size from the embed and from Markdown's alt text", () => {
    expect(imageAlias("300")).toEqual({ alt: "", size: "300" });
    expect(imageAlias("A map|300x200")).toEqual({ alt: "A map", size: "300x200" });
    expect(imageAlias("A map")).toEqual({ alt: "A map", size: "" });
    expect(imageAlias("Ratio 4|3 notes")).toEqual({ alt: "Ratio 4|3 notes", size: "" });
  });

  it("keep their share of Obsidian's reading line in the PDF, and their pixel width in the EPUB", async () => {
    const images = ["![[wide.png]]", "![[wide.png|350]]", "![[wide.png|A wide picture|175]]", "![Described|700](wide.png)", "![[wide.png|5000]]"];
    const built = await buildBook(book(images.join("\n\n"), { "wide.png": png(2400, 600) }), "Book.md", fonts);
    const pics = built.layout.pages.flatMap((p) => p.draws).filter((d) => d.kind === "image");
    expect(pics).toHaveLength(5);
    const measure = pics[0].w;
    expect(pics[1].w / measure).toBeCloseTo(350 / OBSIDIAN_LINE_PX, 2);
    expect(pics[2].w / measure).toBeCloseTo(175 / OBSIDIAN_LINE_PX, 2);
    expect(pics[3].w).toBeCloseTo(measure, 1);
    expect(pics[4].w).toBeCloseTo(measure, 1);
    const alts = built.book.chapters[0].blocks.flatMap((b) => (b.kind === "image" ? [b.image.alt] : []));
    expect(alts).toEqual(["", "", "A wide picture", "Described", ""]);

    const epub = await JSZip.loadAsync(await writeEpub(built.book, { accessiblePack: false, fonts }));
    const xhtml = await epub.file(Object.keys(epub.files).find((f) => /ch1\.xhtml$/.test(f))!)!.async("string");
    const widths = [...xhtml.matchAll(/<img [^>]*?(?:width="(\d+)")?\/>/g)].map((m) => m[1] ?? null);
    expect(widths).toEqual([null, "350", "175", "700", "5000"]);
  });

  it("leave a table that holds an embed with a size in one piece", async () => {
    const built = await buildBook(book("| A | B |\n| -- | -- |\n| ![[wide.png\\|300]] | text |", { "wide.png": png(200, 100) }), "Book.md", fonts);
    const table = built.book.chapters[0].blocks.find((b) => b.kind === "table");
    expect(table?.kind === "table" && table.rows[0].length).toBe(2);
  });
});

describe("tasks", () => {
  it("draw a box, ticked when done, in place of the bullet, and read their state out in the ebook", async () => {
    const built = await buildBook(book("- [ ] write the draft\n- [x] pick a title\n- a plain item"), "Book.md", fonts);
    const list = built.book.chapters[0].blocks.find((b) => b.kind === "list");
    expect(list?.kind === "list" && list.tasks).toEqual([false, true, null]);
    const draws = built.layout.pages.flatMap((p) => p.draws);
    expect(draws.filter((d) => d.kind === "rect")).toHaveLength(2);
    expect(draws.filter((d) => d.kind === "path")).toHaveLength(1);
    const text = lines(built.layout.pages).join("");
    expect(text).not.toMatch(/\[ \]|\[x\]/);
    expect(text).toContain("•aplainitem");

    const es = await buildBook(memVault({ "Book.md": "---\nbook: true\ntitle: T\nauthor: A\nlanguage: es\n---\n## Chapters\n1. [[One]]\n", "One.md": "# Uno\n\n- [x] hecho\n- [ ] no\n" }), "Book.md", fonts);
    const epub = await JSZip.loadAsync(await writeEpub(es.book, { accessiblePack: false, fonts }));
    const xhtml = await epub.file(Object.keys(epub.files).find((f) => /ch1\.xhtml$/.test(f))!)!.async("string");
    expect(xhtml).toContain('<ul class="tasks">');
    expect(xhtml).toMatch(/<li class="task"><p[^>]*><span class="task-box done" aria-hidden="true"><\/span><span class="sr">Hecho: <\/span>hecho<\/p><\/li>/);
    expect(xhtml).toContain('<span class="sr">Pendiente: </span>no');
  });
});

describe("embeds", () => {
  it("print the one block a ^block link points at", async () => {
    const other = "# Other\n\n## Next\nThe marked paragraph,\non two lines. ^para\n\n- first\n- the marked item ^item\n- third\n\n| A | B |\n| - | - |\n| 1 | 2 |\n^table\n\nNot this. With a note.[^n]\n\n[^n]: The note.";
    const built = await buildBook(book("![[Other#^para]]\n\n![[Other#^item]]\n\n![[Other#^table]]\n\n![[Other#^missing]]", { "Other.md": other }), "Book.md", fonts);
    const kinds = built.book.chapters[0].blocks.map((b) => b.kind);
    expect(kinds).toEqual(["paragraph", "list", "table"]);
    const text = lines(built.layout.pages).join("");
    expect(text).toContain("Themarkedparagraph,ontwolines.");
    expect(text).toContain("themarkeditem");
    expect(text).not.toContain("Next");
    expect(text).not.toContain("third");
    expect(text).not.toContain("Notthis");
    expect(built.book.warnings.map((w) => w.message)).toContain("Block ^missing not found in Other");
  });

  it("never print the size of an image left inside a line of text", async () => {
    const built = await buildBook(book("Some text ![[pic.png|200]] and more.", { "pic.png": png(20, 20) }), "Book.md", fonts);
    const text = lines(built.layout.pages).join("");
    expect(text).toContain("Sometextandmore.");
    expect(text).not.toMatch(/200|\uE0F5/);
  });
});

describe("code blocks", () => {
  it("wrap a long line after a space, a comma or an opening bracket, or before a dot, not inside a name", () => {
    const line = "def a_very_long_function_name_that_goes_beyond_the_measure(argument_one, argument_two, argument_three):";
    const cut = codeCut(line, 64);
    expect(line.slice(0, cut)).toBe("def a_very_long_function_name_that_goes_beyond_the_measure(");
    expect(codeCut("x".repeat(100), 64)).toBe(64);
    expect(codeCut("short", 64)).toBe(5);
    expect(codeCut(`${"a".repeat(53)}.method.other.value.more`, 64)).toBe(60);
  });
});
