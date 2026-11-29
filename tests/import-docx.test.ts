// Tests for importing Word files. Each fixture in tests/fixtures/docx is turned into Markdown and a
// report, and compared with the saved result in tests/fixtures/docx/expected/.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { importDocx } from "../src/project/import-docx";
import { parseXml } from "./docx-helper";

const load = async (name: string) => new Uint8Array(await readFile(new URL(`./fixtures/docx/${name}.docx`, import.meta.url)));
const FIXTURES = ["word-like", "pandoc", "libreoffice", "spanish-patterns", "tracked-and-extras", "formatting", "structure", "own-styles"];

describe("importDocx", () => {
  it.each(FIXTURES)("%s gives the expected Markdown, chapters and report", async (name) => {
    const r = await importDocx(await load(name), parseXml, `${name}.docx`);
    const summary = {
      title: r.title,
      author: r.author,
      language: r.language,
      sections: r.sections,
      chapters: r.chapters.map((c) => ({ title: c.title, kind: c.kind, body: c.body })),
      assets: r.assets.map((a) => `${a.name} ${a.mime} ${a.data.byteLength > 0 ? "bytes" : "EMPTY"}`),
      report: r.report,
    };
    await expect(JSON.stringify(summary, null, 2) + "\n").toMatchFileSnapshot(`./fixtures/docx/expected/${name}.json`);
  });

  it.each(FIXTURES)("%s: words missing from the book are only what the report already says was left out", async (name) => {
    const r = await importDocx(await load(name), parseXml, `${name}.docx`);
    const declared = new Set(r.report.items.map((i) => i.code));
    if (r.report.words.missing.length) expect(["tables", "textBoxes", "equations"].some((c) => declared.has(c as never))).toBe(true);
    expect(r.report.words.source).toBeGreaterThan(0);
  });

  it("formatting.docx: the Markdown it makes is read back as a table, aligned paragraphs and styled text", async () => {
    const { parseMarkdown } = await import("../src/engine/markdown");
    const r = await importDocx(await load("formatting"), parseXml, "formatting.docx");
    let n = 0;
    const { blocks } = await parseMarkdown(r.chapters[0].body, { file: "a.md", lang: "en", smart: true, nextId: () => `b${++n}`, resolve: () => null, readNote: async () => "", warnings: [] });
    const table = blocks.find((b) => b.kind === "table");
    expect(table?.kind === "table" && [table.header.length, table.rows.length]).toEqual([3, 2]);
    expect(blocks.flatMap((b) => (b.kind === "paragraph" && b.align ? [b.align] : []))).toEqual(["center", "right"]);
    const styles = blocks.flatMap((b) => (b.kind === "paragraph" ? b.inlines : [])).flatMap((i) => (i.kind === "text" ? [i.style] : []));
    expect(styles.some((x) => x.sub)).toBe(true);
    expect(styles.some((x) => x.sup)).toBe(true);
    expect(styles.some((x) => x.strike)).toBe(true);
    expect(styles.some((x) => x.smallCaps)).toBe(true);
  });

  it("own-styles.docx: offers its own style as chapter titles, and splits the book when told to", async () => {
    const plain = await importDocx(await load("own-styles"), parseXml, "own-styles.docx");
    expect(plain.report.titleStyles.map((x) => x.id)).toEqual(["TituloCapitulo"]);
    const split = await importDocx(await load("own-styles"), parseXml, "own-styles.docx", { titleStyles: ["TituloCapitulo"] });
    expect(split.report.titleStyles).toEqual([]);
    expect(split.chapters.map((c) => c.title)).toEqual(["Untitled", "El comienzo", "La mitad", "El final"]);
    expect(split.report.words.missing).toEqual([]);
  });

  it("structure.docx: scene breaks, verse lines and cleanup", async () => {
    const r = await importDocx(await load("structure"), parseXml, "structure.docx");
    const body = r.chapters.find((c) => c.title === "Capítulo uno")?.body ?? "";
    expect(body.match(/\* \* \*/g)).toHaveLength(4);
    expect(body).toContain("La mar es honda  \ny el cielo es breve  \nnadie vuelve del olvido");
    expect(body).not.toMatch(/ {2,}[^\n]/);
    expect(r.chapters.map((c) => c.kind ?? "")).toEqual(["dedication", "", "part", "", "", "part", "", "", "", "about-the-author"]);
  });

  it("a ruled line (empty paragraph with a border, as Google Docs and Word write it) becomes a scene break", async () => {
    const { default: JSZip } = await import("jszip");
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const rule = '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>';
    const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const doc = `<?xml version="1.0"?><w:document ${NS}><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Uno</w:t></w:r></w:p>${para("Antes de la raya.")}${rule}${para("Después de la raya.")}</w:body></w:document>`;
    const z = new JSZip();
    z.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    z.file("word/document.xml", doc);
    const r = await importDocx(await z.generateAsync({ type: "uint8array" }), parseXml, "raya.docx");
    expect(r.chapters[0].body).toMatch(/Antes de la raya\.\s+\* \* \*\s+Después de la raya\./);
  });

  it.each(["pandoc-rule", "lo-pandoc-rule", "word-rule"])("%s.docx: the horizontal line in each program's own format is a scene break", async (name) => {
    const r = await importDocx(await load(name), parseXml, `${name}.docx`);
    const body = r.chapters[0].body;
    expect(body).toMatch(/Antes de la \*?raya\*?\.[^]*\* \* \*\s+Después de la raya\./);
    if (name !== "word-rule") expect(body).toContain("[^1]: Una nota.");
  });

  it("rejects a file that is not a .docx", async () => {
    await expect(importDocx(new Uint8Array([1, 2, 3]), parseXml)).rejects.toThrow("docx.notDocx");
  });

  it("rejects a zip that has no Word document", async () => {
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    z.file("hello.txt", "hi");
    await expect(importDocx(await z.generateAsync({ type: "uint8array" }), parseXml)).rejects.toThrow("docx.notDocx");
  });
});
