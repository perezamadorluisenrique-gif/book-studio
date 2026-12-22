// Citations through a whole book: the text, the notes, the EPUB, the printed pages and what goes wrong.
import JSZip from "jszip";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { loadBook } from "../../src/engine/book";
import { writeEpub } from "../../src/engine/epub";
import type { FontSet } from "../../src/engine/fonts";
import type { TextDraw } from "../../src/engine/layout/types";
import { inlineText, type Block, type Book, type Inline } from "../../src/engine/model";
import { writePdf } from "../../src/engine/pdf";
import { testFonts } from "../helpers/fonts";
import { layoutHyphenated } from "../helpers/layout";
import { memVault } from "../helpers/memVault";

const BIB = `@book{cervantes2004, author = {Cervantes, Miguel de}, title = {Don Quijote de la Mancha}, publisher = {Real Academia Española}, date = {2004}}
@article{lopez2019, author = {López, Ana and Ruiz, Pedro}, title = {La lectura en pantalla}, journaltitle = {Revista de Lectura}, volume = {12}, number = {3}, pages = {45-60}, date = {2019}, doi = {10.1000/xyz}}
@book{lopez2019b, author = {López, Ana and Ruiz, Pedro}, title = {Leer hoy}, publisher = {Tinta}, date = {2019}}
@book{unused2000, author = {Nadie, N.}, title = {Sin citar}, publisher = {X}, date = {2000}}`;

const manifest = (front: string, chapters = "1. [[Uno]]", rest = "") => `---\nbook: true\ntitle: T\nauthor: A\n${front}\n---\n## Chapters\n${chapters}\n${rest}`;
const load = (front: string, one: string, more: Record<string, string> = {}, chapters?: string, rest?: string) =>
  loadBook(memVault({ "Book.md": manifest(front, chapters, rest), "Uno.md": one, "refs.bib": BIB, ...more }), "Book.md");

const ES = "language: es\nbibliography: refs.bib";
const flat = (blocks: Block[]): string[] =>
  blocks.flatMap((b) => (b.kind === "paragraph" || b.kind === "heading" ? [inlineText(b.inlines)] : b.kind === "code" ? [b.text] : b.kind === "blockquote" ? flat(b.blocks) : b.kind === "list" ? b.items.flatMap(flat) : b.kind === "table" ? [b.header, ...b.rows].map((r) => r.map(inlineText).join("|")) : b.kind === "image" ? [`${b.image.alt}/${b.image.caption}`] : []));
const text = (book: Book, chapter = 0) => flat(book.chapters[chapter].blocks).map((t) => t.replace(/\n|\u00a0/g, " "));
const refsOf = (inlines: Inline[]) => inlines.flatMap((i) => (i.kind === "text" && i.style.ref ? [`${i.style.ref}:${i.text}`] : []));
const messages = (book: Book) => book.warnings.map((w) => w.message);

describe("a book with citations", () => {
  it("writes the citations and adds the references in Spanish", async () => {
    const book = await load(ES, "# Uno\n\nSe lee más [véase @lopez2019, p. 47; @cervantes2004] y @lopez2019b lo confirman.\n");
    expect(text(book)).toEqual(["Se lee más (véase López y Ruiz, 2019a, p. 47; Cervantes, 2004) y López y Ruiz (2019b) lo confirman."]);
    const last = book.chapters[1];
    expect([last.titleText, last.type, last.matter]).toEqual(["Referencias", "bibliography", "back"]);
    expect(flat(last.blocks).map((t) => t.slice(0, 12))).toEqual(["Cervantes, M", "López, A. y ", "López, A. y "]);
    expect(messages(book)).toEqual([]);
  });

  it("links each citation to its entry, and keeps the style around it", async () => {
    const book = await load(ES, "# Uno\n\n*En cursiva [@cervantes2004] sigue.* [**@lopez2019**](https://a.com/x)\n");
    const p = book.chapters[0].blocks[0];
    if (p.kind !== "paragraph") throw new Error("paragraph");
    expect(refsOf(p.inlines).join("")).toContain("ref-cervantes2004:");
    expect(p.inlines.every((i) => i.kind !== "text" || i.style.italic || i.text.trim() === "" || i.style.href)).toBe(true);
    // Words that already are a link keep their own.
    expect(p.inlines.filter((i) => i.kind === "text" && i.style.href).every((i) => i.kind === "text" && !i.style.ref)).toBe(true);
    expect(book.chapters[1].blocks.map((b) => b.kind === "paragraph" && b.entry)).toContain("ref-cervantes2004");
  });

  it("reads citations in titles, notes, lists, tables, quotes, captions and over two lines", async () => {
    const book = await load(
      "bibliography: refs.bib",
      `# About @cervantes2004

Text.[^1] And ^[an inline note, [@lopez2019b]].

> Quote [@cervantes2004,
> p. 3].

- item [@cervantes2004]

| a | b |
|---|---|
| x | [@cervantes2004] |

![Alt [@cervantes2004]](p.png "Caption [@cervantes2004]")

[^1]: Note, see [@lopez2019].
`,
    );
    expect(book.chapters[0].titleText).toBe("About Cervantes (2004)");
    expect(refsOf(book.chapters[0].title)).toEqual([]);
    expect(book.chapters[0].notes.map((n) => flat(n.blocks)[0])).toEqual(["Note, see (López & Ruiz, 2019a).", "an inline note, (López & Ruiz, 2019b)"]);
    const all = text(book).join("\n");
    expect(all).toContain("Quote (Cervantes, 2004, p. 3).");
    expect(all).toContain("x|(Cervantes, 2004)");
    expect(all).toContain("Alt (Cervantes, 2004)/Caption (Cervantes, 2004)");
    expect(all).not.toMatch(/[\uE000-\uF8FF]/);
  });

  it("joins a citation cut by the end of a line without cutting the paragraph", async () => {
    const book = await load("bibliography: refs.bib", "# Uno\n\nOne\n[@cervantes2004,\np. 3].\nTwo.\n\nThree [@cervantes2004,\np. 4], and four.\n");
    expect(text(book)).toEqual(["One (Cervantes, 2004, p. 3). Two.", "Three (Cervantes, 2004, p. 4), and four."]);
  });

  it("numbers Vancouver by order of appearance, counting a note where it is called", async () => {
    const book = await load("bibliography: refs.bib\ncitation-style: vancouver", "# Uno\n\nA.[^n] B [@cervantes2004]. C [@lopez2019].\n\n[^n]: See [@lopez2019].\n");
    expect(text(book)[0]).toBe("A. B (2). C (1).");
    expect(flat(book.chapters[1].blocks).map((t) => t.slice(0, 5))).toEqual(["1. Ló", "2. Ce"]);
  });

  it("leaves code, addresses, emails and escaped signs alone", async () => {
    const book = await load("bibliography: refs.bib", "# Uno\n\n`[@cervantes2004]` me@site.com \\@cervantes2004 <https://x.com/@cervantes2004>\n\n    [@cervantes2004] indented\n\n```\n[@cervantes2004]\n```\n");
    expect(text(book)).toEqual(["[@cervantes2004] me@site.com @cervantes2004 https://x.com/@cervantes2004", "[@cervantes2004] indented", "[@cervantes2004]"]);
    expect(book.chapters).toHaveLength(1);
    expect(messages(book)).toEqual([]);
  });

  it("without a bibliography nothing changes", async () => {
    const book = await load("language: es", "# Uno\n\nAsí [@cervantes2004].\n");
    expect(text(book)).toEqual(["Así [@cervantes2004]."]);
    expect(book.chapters).toHaveLength(1);
  });

  it("puts the references in the chapter the author made for them, after its text", async () => {
    const book = await load(ES, "# Uno\n\nX [@cervantes2004].\n", { "Referencias.md": "# Referencias\n\nObras citadas en el texto.\n", "Fin.md": "# Fin\n\nAdiós.\n" }, "1. [[Uno]]", "## Back matter\n- [[Referencias]]\n- [[Fin]]\n");
    expect(book.chapters.map((c) => c.titleText)).toEqual(["Uno", "Referencias", "Fin"]);
    expect(text(book, 1)[0]).toBe("Obras citadas en el texto.");
    expect(text(book, 1)[1]).toMatch(/^Cervantes, M/);
  });

  it("lists uncited works with nocite", async () => {
    expect(text(await load(`${ES}\nnocite: "@*"`, "# Uno\n\nX.\n"), 1)).toHaveLength(4);
    expect(text(await load(`${ES}\nnocite: ["@unused2000"]`, "# Uno\n\nX.\n"), 1)).toHaveLength(1);
  });

  it("takes several files, wikilinks and CSL-JSON", async () => {
    const json = JSON.stringify([{ id: "doe", type: "book", title: "A Book", author: [{ family: "Doe", given: "Jane" }], issued: { "date-parts": [[1999]] } }]);
    for (const value of ['"[[refs.bib]]"', "[[refs.bib]]", '["[[refs.bib]]", more.json]', "\n  - refs.bib\n  - more.json"]) {
      const book = await load(`bibliography: ${value}`, `# Uno\n\nX [@cervantes2004]${value.includes("more") ? " [@doe]" : ""}.\n`, { "more.json": json });
      expect(messages(book)).toEqual([]);
      expect(book.chapters[1].blocks).toHaveLength(value.includes("more") ? 2 : 1);
      expect(book.embeds.has("refs.bib")).toBe(true);
    }
  });

  it("says what is missing, once per chapter and with its name", async () => {
    const book = await load(ES, "# El principio\n\nX [@nadie] y otra vez [@nadie].\n\nHola @fulano.\n");
    expect(text(book)).toEqual(["X [@nadie?] y otra vez [@nadie?].", "Hola @fulano."]);
    expect(messages(book)).toEqual(["Chapter “El principio” cites @nadie, which is not in refs.bib.", "Chapter “El principio” cites @fulano, which is not in refs.bib. If it is not a citation, write \\@fulano."]);
    expect(book.warnings[0].src).toEqual({ file: "Uno.md", line: 3 });
    expect(book.warnings[1].src).toEqual({ file: "Uno.md", line: 5 });
    expect(book.chapters).toHaveLength(1);
  });

  it("never stops on bad data", async () => {
    const text2 = "# Uno\n\nX [@cervantes2004].\n";
    expect(messages(await load("bibliography: nope.bib", text2))).toEqual(["Bibliography file not found: nope.bib"]);
    expect(messages(await load("bibliography: empty.bib", text2, { "empty.bib": "" }))[0]).toBe("empty.bib has no references.");
    expect(messages(await load("bibliography: bad.json", text2, { "bad.json": "{not json" }))[0]).toMatch(/^bad\.json: /);
    expect(messages(await load("bibliography: refs.bib\ncitation-style: chicago", text2))[0]).toContain("“chicago” is not one of");
    expect(messages(await load("bibliography: refs.bib\nlanguage: fr", text2))[0]).toContain("only English and Spanish");
    const many = Array.from({ length: 9 }, (_, k) => `@book{k${k}, title = {T}`).join("\n");
    expect(messages(await load("bibliography: many.bib", text2, { "many.bib": many })).filter((m) => m.startsWith("many.bib")).length).toBeLessThanOrEqual(6);
  });
});

describe("the files of a book with citations", () => {
  let fonts: FontSet;
  beforeAll(async () => {
    fonts = await testFonts();
  });
  const body = "# Uno\n\nSe lee más [@lopez2019, p. 47; @cervantes2004] cada año.\n";

  it("EPUB: links, list and roles", async () => {
    const zip = await JSZip.loadAsync(await writeEpub(await load(ES, body), { accessiblePack: false }));
    const one = await zip.file("EPUB/text/ch1.xhtml")!.async("string");
    const refs = await zip.file("EPUB/text/ch2.xhtml")!.async("string");
    expect(one).toContain('href="ch2.xhtml#ref-lopez2019" epub:type="biblioref" role="doc-biblioref"');
    expect(refs).toContain('role="doc-bibliography"');
    expect(refs).toMatch(/<ul class="references">\n<li id="ref-cervantes2004">[\s\S]*<li id="ref-lopez2019">[\s\S]*<\/ul>/);
    expect(refs).toContain('<a href="https://doi.org/10.1000/xyz">');
    expect(await zip.file("EPUB/css/book.css")!.async("string")).toContain(".references");
  });

  it("PDF: entries hang, and links only when asked", async () => {
    for (const on of [false, true]) {
      const book = await load(on ? `${ES}\npdf-links: true` : ES, body);
      const layout = await layoutHyphenated(book, fonts);
      const page = layout.pages.find((p) => p.draws.some((d) => d.kind === "text" && d.anchor))!;
      const starts = page.draws.filter((d): d is TextDraw => d.kind === "text" && !!d.anchor);
      expect(starts.map((d) => d.anchor)).toEqual(["ref-cervantes2004", "ref-lopez2019"]);
      const lines = page.draws.filter((d): d is TextDraw => d.kind === "text" && d.y > starts[1].y + 1 && d.y < starts[1].y + 16);
      expect(Math.min(...lines.map((d) => d.x)) - starts[1].x).toBeGreaterThan(10);
      const doc = await PDFDocument.load(await writePdf(book, layout, fonts));
      const annots = doc.getPages().flatMap((p) => p.node.Annots()?.asArray().map((a) => doc.context.lookup(a, PDFDict)) ?? []);
      expect(annots).toHaveLength(on ? 2 : 0);
      if (on) {
        const target = doc.getPages()[layout.pages.indexOf(page)];
        for (const a of annots) expect(a.lookup(PDFName.of("Dest"), PDFArray).get(0)).toBe(target.ref);
      }
    }
  });
});
