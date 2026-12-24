// Habits found in Word files that people really made (24 public ones from Zenodo, December 2026: novels, memoirs,
// theses, papers; saved by Word, Google Docs, LibreOffice and WPS). Each one lost words, printed stars or gave a
// book with a single chapter. The files themselves are not kept here; these are the smallest pages that do the same.
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../src/engine/markdown";
import { importDocx } from "../src/project/import-docx";
import { BOLD_LINES, importText, projectFromImport } from "../src/project/import-text";
import { parseXml } from "./docx-helper";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const run = (t: string, look = ""): string => `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (inner: string, style = ""): string => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${inner.startsWith("<") ? inner : run(inner)}</w:p>`;
const bold = (t: string): string => p(run(t, "<w:b/>"));
const PROSE = "Esa mañana el tren llegó con dos horas de retraso y nadie en el andén parecía tener prisa por preguntar.";

async function word(body: string, extra: { notes?: string; creator?: string } = {}): ReturnType<typeof importDocx> {
  return importDocx(await docx(body, extra), parseXml, "Mi novela.docx");
}
async function docx(body: string, { notes, creator }: { notes?: string; creator?: string } = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("word/document.xml", `<w:document ${NS}><w:body>${body}</w:body></w:document>`);
  zip.file("word/styles.xml", `<w:styles ${NS}>${[["Title", "Title"], ["Subtitle", "Subtitle"], ["Heading1", "heading 1"]].map(([id, name]) => `<w:style w:styleId="${id}"><w:name w:val="${name}"/></w:style>`).join("")}</w:styles>`);
  if (notes) zip.file("word/footnotes.xml", `<w:footnotes ${NS}>${notes}</w:footnotes>`);
  if (creator) zip.file("docProps/core.xml", `<cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${creator}</dc:creator></cp:coreProperties>`);
  return zip.generateAsync({ type: "uint8array" });
}
const titles = (r: { chapters: { title: string }[] }): string[] => r.chapters.map((c) => c.title);

describe("no word is lost", () => {
  it("the Title style on two lines is one title, and on later lines a chapter", async () => {
    const r = await word(p("Cotejar no basta y", "Title") + p("otras mentiras", "Title") + p("Uno", "Heading1") + p(PROSE) + p("Conclusiones", "Title") + p(PROSE));
    expect(r.title).toBe("Cotejar no basta y otras mentiras");
    expect(titles(r)).toEqual(["Uno", "Conclusiones"]);
    expect(r.report.words.missing).toEqual([]);
  });

  it("the Subtitle style used again for a paragraph keeps the paragraph", async () => {
    const r = await word(p("El faro", "Title") + p("Una historia", "Subtitle") + p(PROSE) + p("Otra cosa dicha más abajo", "Subtitle"));
    expect(r.subtitle).toBe("Una historia");
    expect(r.chapters[0].body).toContain("Otra cosa dicha más abajo");
  });

  it("a footnote inside a table and one inside a text box keep their text", async () => {
    const note = (id: number, ...paras: string[]): string => `<w:footnote w:id="${id}">${paras.map((t) => p(t)).join("")}</w:footnote>`;
    const ref = (id: number): string => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;
    const table = `<w:tbl><w:tr><w:tc>${p(run("Celda") + ref(1))}</w:tc></w:tr></w:tbl>`;
    const box = `<w:p>${run("Texto")}<w:r><w:pict><w:txbxContent>${p(run("Cuadro") + ref(2))}</w:txbxContent></w:pict></w:r></w:p>`;
    const r = await word(table + box, { notes: note(1, "Nota de la tabla.", "Segundo párrafo.") + note(2, "Nota del cuadro.") });
    const { body } = r.chapters[0];
    expect(body).toContain("[^1]: Nota de la tabla.<br>Segundo párrafo.");
    expect(body).toContain("[^2]: Nota del cuadro.");
    expect(r.report.words.missing).toEqual([]);
  });

  it("a table inside a cell keeps its words", async () => {
    const inner = `<w:tbl><w:tr><w:tc>${p("dentro")}</w:tc></w:tr></w:tbl>`;
    const r = await word(`<w:tbl><w:tr><w:tc>${p("fuera")}${inner}</w:tc></w:tr></w:tbl>`);
    expect(r.chapters[0].body).toContain("fuera<br>dentro");
  });

  it("text moved with tracked changes, and letters written as a formula, are in the book; a fraction is reported", async () => {
    const math = (inner: string): string => `<m:oMath>${inner}</m:oMath>`;
    const letters = (t: string): string => `<m:r><m:t>${t}</m:t></m:r>`;
    const r = await word(
      `<w:p>${run("Aquí ")}<w:moveTo>${run("llegó esto")}</w:moveTo></w:p>` +
        `<w:p>${run("La línea H")}${math(letters("α"))}${run(" mide 10")}${math(`<m:sSup><m:e>${letters("2")}</m:e><m:sup>${letters("3")}</m:sup></m:sSup>`)}</w:p>` +
        `<w:p>${run("Y esto ")}${math(`<m:f><m:num>${letters("a")}</m:num><m:den>${letters("b")}</m:den></m:f>`)}</w:p>`,
    );
    const { body } = r.chapters[0];
    expect(body).toContain("Aquí llegó esto");
    expect(body).toContain("La línea Hα mide 102<sup>3</sup>");
    expect(r.report.items).toContainEqual({ code: "equations", count: 1 });
  });

  it("a whole paragraph in a heading style is text, and a note in a chapter title goes to the text below", async () => {
    const long = `${PROSE} ${PROSE} ${PROSE}`;
    const r = await word(p(run("Uno") + '<w:r><w:footnoteReference w:id="1"/></w:r>', "Heading1") + p(PROSE) + p(long, "Heading1"), { notes: `<w:footnote w:id="1">${p("Aviso.")}</w:footnote>` });
    expect(titles(r)).toEqual(["Uno"]);
    expect(r.chapters[0].body).toContain(`${PROSE}[^1]`);
    expect(r.chapters[0].body).toContain("[^1]: Aviso.");
    expect(r.chapters[0].body).toContain(long);
  });
});

describe("chapters without heading styles", () => {
  it.each([
    ["CAPÍTULO 1", "CAPÍTULO 2"],
    ["Capítulo uno: El tren", "Capítulo dos: El andén"],
    ["Chapitre 1", "Chapitre 2"],
    ["Chương 1: Con gái", "Chương 2: Gió"],
  ])("bold “%s” lines start chapters, with the prologue and epilogue next to them", async (one, two) => {
    const r = await word(bold("Prólogo") + p(PROSE) + bold(one) + p(PROSE) + bold(two) + p(PROSE) + bold("Epílogo") + p(PROSE));
    expect(titles(r)).toEqual(["Prólogo", one, two, "Epílogo"]);
    expect(r.report.titleStyles).toEqual([]);
  });

  it("lines with only a number count as chapters when they go 1, 2, 3 with text between them", async () => {
    const r = await word(["1", "2", "3"].map((n) => p(n) + p(PROSE) + p(PROSE) + p(PROSE)).join(""));
    expect(titles(r)).toEqual(["1", "2", "3"]);
    // A numbered list typed by hand is not a book in chapters.
    expect(titles(importText("1.\n\nPan\n\n2.\n\nLeche\n\n3.\n\nHuevos", "lista.md"))).toEqual(["lista"]);
    // Two numbers are not enough to be sure.
    expect((await word(["1", "2"].map((n) => p(n) + p(PROSE) + p(PROSE) + p(PROSE)).join(""))).chapters).toHaveLength(1);
  });

  it("asks about short bold lines, and splits the book only when told to", async () => {
    const body = ["El tren", "El andén", "La vuelta"].map((t) => bold(t) + p(PROSE).repeat(6)).join("");
    const plain = await word(body);
    expect(plain.chapters).toHaveLength(1);
    expect(plain.report.titleStyles).toEqual([{ id: BOLD_LINES, name: "", count: 3, examples: ["El tren", "El andén", "La vuelta"] }]);
    const split = await importDocx(await docx(body), parseXml, "x.docx", { titleStyles: [BOLD_LINES] });
    expect(titles(split)).toEqual(["El tren", "El andén", "La vuelta"]);
  });

  it("does not ask about a dialogue where the questions are bold", async () => {
    const r = await word([1, 2, 3, 4].map(() => bold("¿Y tú qué hiciste?") + p(PROSE)).join(""));
    expect(r.report.titleStyles).toEqual([]);
  });

  it("“# **The trip**” (Markdown from Google Docs) is the chapter “The trip”", () => {
    expect(titles(importText("# **The trip**\n\nText.\n\n# *Home*\n\nText."))).toEqual(["The trip", "Home"]);
  });
});

describe("name of the book and of the author", () => {
  it.each(["DELL", "python-docx", "Un-named", "Microsoft Office User", "cp9", "Usuario", "ANA-PC"])("“%s” is the computer, not the author", async (creator) => {
    expect((await word(p(PROSE), { creator })).author).toBeUndefined();
  });
  it.each(["Danny", "Ana Pérez", "Lope de Vega", "Appleton"])("“%s” can be the author", async (creator) => {
    expect((await word(p(PROSE), { creator })).author).toBe(creator);
  });
  it("a file with chapters but no title is named after the file", async () => {
    const r = await word(p("Uno", "Heading1") + p(PROSE));
    expect(projectFromImport(r, { id: "a", now: 1, fileName: "Mi novela.docx" }).name).toBe("Mi novela");
  });
});

it("the engine reads a line break in a footnote as a break, not as a tag", async () => {
  let n = 0;
  const parsed = await parseMarkdown("Uno.<br>Dos.", { file: "a.md", lang: "es", smart: false, nextId: () => `b${++n}`, resolve: () => null, readNote: async () => "", warnings: [] });
  const all = JSON.stringify(parsed.blocks);
  expect(all).toContain("Dos.");
  expect(all).not.toContain("<br>");
});
