// A Notion export (··· → Export → Markdown & CSV) becomes a book. The files here imitate that format: names and
// folders with 32 hex digits, encoded links, a .csv per database, properties, <aside> callouts and repeated captions.
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { isNotionExport, isNotionHtml, notionToProjects, parseCsv } from "../src/project/from-notion";
import { filesToProjects } from "../src/project/from-vault";
import type { Project } from "../src/project/model";
import { importZip } from "../src/project/zip";
import { pngHeader } from "./helpers/png";

const opts = { now: 1, newId: () => "new" };
const id = (n: number) => n.toString(16).padStart(32, "a");
const link = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const png = pngHeader(100, 100);

function filesOf(m: Record<string, string | Uint8Array>) {
  const bytes = (p: string) => (typeof m[p] === "string" ? new TextEncoder().encode(m[p]) : m[p]);
  return { paths: Object.keys(m), text: async (p: string) => new TextDecoder().decode(bytes(p)), bytes: async (p: string) => bytes(p) };
}
const read = async (m: Record<string, string | Uint8Array>, more = {}) => notionToProjects(filesOf(m), { ...opts, ...more });
const titles = (p: Project) => p.sections.flatMap((s) => s.chapterIds).map((c) => p.chapters.find((x) => x.id === c)!.title);
const body = (p: Project, title: string) => p.chapters.find((c) => c.title === title)!.body;

const NOVEL = `The Salt Road ${id(1)}`;
const novel = {
  [`${NOVEL}.md`]: `# 📖 The Salt Road\n\nA note before we start.\n\n[Prologue](${link(`${NOVEL}/Prologue ${id(2)}.md`)})\n\n[🔥 Zebra (draft 1)](${link(`${NOVEL}/Zebra (draft 1) ${id(3)}.md`)})\n\n[Apple](${link(`${NOVEL}/Apple ${id(4)}.md`)})\n`,
  [`${NOVEL}/Prologue ${id(2)}.md`]: `# Prologue\n\n---\n\nIt rained.\n\n![Untitled](${link(`Prologue ${id(2)}/Untitled.png`)})\n`,
  [`${NOVEL}/Prologue ${id(2)}/Untitled.png`]: png,
  [`${NOVEL}/Zebra (draft 1) ${id(3)}.md`]: `# 🔥 Zebra (draft 1)\n\n# First part\n\nSee [Apple](${link(`Apple ${id(4)}.md`)}) and [the map](https://example.com/map).\n\n<aside>\n💡 Remember **this**.\n\nTwo lines.\n\n</aside>\n\n![The harbour](${link(`Zebra (draft 1) ${id(3)}/Untitled.png`)})\n\nThe harbour\n\nAfter.\n`,
  [`${NOVEL}/Zebra (draft 1) ${id(3)}/Untitled.png`]: png,
  [`${NOVEL}/Apple ${id(4)}.md`]: `# Apple\n\n\`\`\`\n# not a heading [x](y.md)\n\`\`\`\n\nThe end.\n`,
};

describe("Notion export", () => {
  it("knows the format by its file names", () => {
    expect(isNotionExport(Object.keys(novel))).toBe(true);
    expect(isNotionExport(["Book.md", "Images/a.png"])).toBe(false);
    expect(isNotionHtml([`A ${id(1)}.html`, `A ${id(1)}/b.png`])).toBe(true);
  });

  it("makes a book in the order of the links, not of the file names", async () => {
    const { projects, report } = await read(novel);
    expect(projects).toHaveLength(1);
    expect(projects[0].name).toBe("The Salt Road");
    expect(titles(projects[0])).toEqual(["Opening Pages", "Prologue", "Zebra (draft 1)", "Apple"]);
    expect(body(projects[0], "Opening Pages")).toBe("A note before we start.");
    expect(report).toMatchObject({ pages: 4, images: 2, imagesNoAlt: 1, missing: [], databases: [] });
    expect(JSON.stringify(projects[0].chapters)).not.toMatch(/[0-9a-f]{32}/);
  });

  it("keeps the two pictures that share a name apart, and prints a caption once", async () => {
    const [p] = (await read(novel)).projects;
    expect(p.assets.map((a) => a.name)).toEqual(["Untitled.png", "Untitled-2.png"]);
    expect(body(p, "Prologue")).toContain("![](Untitled.png)");
    expect(body(p, "Zebra (draft 1)")).toContain('![The harbour](Untitled-2.png "The harbour")\n\nAfter.');
  });

  it("turns callouts into quotes, lowers headings, keeps web links and leaves code alone", async () => {
    const [p] = (await read(novel)).projects;
    const z = body(p, "Zebra (draft 1)");
    expect(z).toMatch(/^## First part/);
    expect(z).toContain("See Apple and [the map](https://example.com/map).");
    expect(z).toContain("> Remember **this**.\n>\n> Two lines.\n\n![");
    expect(z).not.toContain("aside");
    expect(body(p, "Apple")).toContain("# not a heading [x](y.md)");
  });

  it("opens the zip inside the zip that big exports have", async () => {
    const inner = new JSZip();
    for (const [k, v] of Object.entries(novel)) inner.file(k, v);
    const outer = new JSZip();
    outer.file("ExportBlock-1-Part-1.zip", await inner.generateAsync({ type: "uint8array" }));
    const r = await importZip(await outer.generateAsync({ type: "uint8array" }), opts);
    expect(titles(r.projects[0])).toHaveLength(4);
    expect(r.notion?.pages).toBe(4);
  });

  it("reads exports whose folders carry no id, or that have no folders", async () => {
    const plain = { [`Book ${id(1)}.md`]: `# Book\n\n[Two](Book/${link(`Two ${id(2)}.md`)})\n\n[One](Book/${link(`One ${id(3)}.md`)})`, [`Book/One ${id(3)}.md`]: "# One\n\nText one.", [`Book/Two ${id(2)}.md`]: "# Two\n\nText two." };
    expect(titles((await read(plain)).projects[0])).toEqual(["Two", "One"]);
    const flat = { [`Book ${id(1)}.md`]: `# Book\n\n[Two](${link(`Two ${id(2)}.md`)})\n\n[One](${link(`One ${id(3)}.md`)})`, [`One ${id(3)}.md`]: "# One\n\nText one.", [`Two ${id(2)}.md`]: "# Two\n\nText two." };
    const r = await read(flat);
    expect(r.projects).toHaveLength(1);
    expect(titles(r.projects[0])).toEqual(["Two", "One"]);
  });

  it("uses headings over groups of links as parts", async () => {
    const f = `Book ${id(1)}`;
    const page = (n: number, t: string) => ({ [`${f}/${t} ${id(n)}.md`]: `# ${t}\n\nText of ${t}.` });
    const l = (n: number, t: string) => `[${t}](${link(`${f}/${t} ${id(n)}.md`)})\n\n`;
    const { projects } = await read({ [`${f}.md`]: `# Book\n\n## The sea\n\n${l(2, "A")}${l(3, "B")}## The land\n\n${l(4, "C")}`, ...page(2, "A"), ...page(3, "B"), ...page(4, "C") });
    expect(titles(projects[0])).toEqual(["The sea", "A", "B", "The land", "C"]);
    expect(projects[0].chapters.filter((c) => c.kind === "part").map((c) => c.title)).toEqual(["The sea", "The land"]);
  });

  it("makes parts of pages that only hold pages, and sections of the scenes under a written chapter", async () => {
    const f = `Book ${id(1)}`;
    const long = "Words and more words here. ".repeat(10);
    const { projects } = await read({
      [`${f}.md`]: `# Book\n\n[Part I](${link(`${f}/Part I ${id(2)}.md`)})\n\n[Arrival](${link(`${f}/Arrival ${id(5)}.md`)})`,
      [`${f}/Part I ${id(2)}.md`]: `# Part I\n\n[Dawn](${link(`Part I ${id(2)}/Dawn ${id(3)}.md`)})`,
      [`${f}/Part I ${id(2)}/Dawn ${id(3)}.md`]: "# Dawn\n\nLight.",
      [`${f}/Arrival ${id(5)}.md`]: `# Arrival\n\n${long}\n\n[Scene](${link(`Arrival ${id(5)}/Scene ${id(6)}.md`)})`,
      [`${f}/Arrival ${id(5)}/Scene ${id(6)}.md`]: "# Scene\n\n# Inside\n\nA door.",
    });
    expect(projects[0].chapters.map((c) => [c.title, c.kind])).toEqual([["Part I", "part"], ["Dawn", undefined], ["Arrival", undefined]]);
    expect(body(projects[0], "Arrival")).toMatch(/here\.\n\n## Scene\n\n### Inside\n\nA door\.$/);
  });

  const db = (rows: [string, number, string][], csvOrder: string[]) => {
    const f = `Book ${id(1)}`;
    const m: Record<string, string> = {
      [`${f}.md`]: `# Book\n\n[Chapters](${link(`${f}/Chapters ${id(2)}.csv`)})`,
      [`${f}/Chapters ${id(2)}.csv`]: `\uFEFFName,Status,Due date\n${csvOrder.map((t) => `"${t}",Draft,\n`).join("")}`,
    };
    for (const [t, n, text] of rows) m[`${f}/Chapters ${id(2)}/${t} ${id(n)}.md`] = `# ${t}\n\nStatus: Draft\nDue date: May 1, 2026\n\n${text}`;
    return m;
  };

  it("takes a database's chapters in the order of its table, without the properties", async () => {
    const { projects, report } = await read(db([["Ash", 3, "Note: this stays."], ["Bone", 4, "Text."]], ["Bone", "Ash"]));
    expect(titles(projects[0])).toEqual(["Bone", "Ash"]);
    expect(body(projects[0], "Ash")).toBe("Note: this stays.");
    expect(report.properties).toBe(2);
  });

  it("counts numbered chapters up whatever the table's order is", async () => {
    const rows = [10, 2, 1].map((n) => [`Chapter ${n}`, n + 20, "Text."] as [string, number, string]);
    expect(titles((await read(db(rows, ["Chapter 10", "Chapter 2", "Chapter 1"]))).projects[0])).toEqual(["Chapter 1", "Chapter 2", "Chapter 10"]);
  });

  it("names the tables left out, the subpages that are not in the file and offers to leave notes out", async () => {
    const f = `Book ${id(1)}`;
    const m = {
      [`${f}.md`]: `# Book\n\n[One](${link(`${f}/One ${id(2)}.md`)})\n\n[Lost](https://www.notion.so/Lost-${id(9)}?pvs=21)\n\n[Budget](${link(`${f}/Budget ${id(3)}.csv`)})\n\n[Characters](${link(`${f}/Characters ${id(5)}.md`)})`,
      [`${f}/One ${id(2)}.md`]: "# One\n\nText.",
      [`${f}/Budget ${id(3)}.csv`]: "Name,Cost\nPaper,3\n",
      [`${f}/Budget ${id(3)}/Paper ${id(4)}.md`]: "# Paper\n\nCost: 3\n",
      [`${f}/Characters ${id(5)}.md`]: "# Characters\n\nAna is tall.",
    };
    const all = await read(m);
    expect(all.report).toMatchObject({ databases: ["Budget"], missing: ["Lost"], sideNotes: ["Characters"] });
    expect(titles(all.projects[0])).toEqual(["One", "Characters"]);
    const asked: string[][] = [];
    const r = await filesToProjects(filesOf(m), { ...opts, leaveOut: async (names) => (asked.push(names), true) });
    expect(asked).toEqual([["Characters"]]);
    expect(titles(r.projects[0])).toEqual(["One"]);
  });

  it("splits a book written on one page at its headings, and loses no words", async () => {
    const one = async (text: string) => (await read({ [`My Book ${id(1)}.md`]: `# My Book\n\n${text}` })).projects[0];
    const a = await one("# Chapter 1\n\nA.\n\n## Scene\n\nB.\n\n## Other\n\nC.");
    expect([a.name, ...titles(a)]).toEqual(["My Book", "Chapter 1"]);
    const b = await one("Hello.\n\n# Uno\n\nA.\n\n# Dos\n\nB.");
    expect(titles(b)).toEqual(["Opening Pages", "Uno", "Dos"]);
    const c = await one("---\n\nkey: value\n\n---\n\nJust text.");
    expect(titles(c)).toEqual(["My Book"]);
    expect(c.chapters[0].body).toContain("key: value");
  });

  it("makes one book of pages exported side by side, and one per page that holds pages", async () => {
    const { projects } = await read({ ...novel, [`Chapter 10 ${id(20)}.md`]: "# Chapter 10\n\nB.", [`Chapter 9 ${id(21)}.md`]: "# Chapter 9\n\nA." });
    expect(projects.map((p) => p.name)).toEqual(["The Salt Road", "Notion"]);
    expect(titles(projects[1])).toEqual(["Chapter 9", "Chapter 10"]);
  });

  it("says when the export is in HTML, and still opens our own copies first", async () => {
    await expect(filesToProjects(filesOf({ [`A ${id(1)}.html`]: "<html>" }), opts)).rejects.toThrow("notion.html");
    const r = await filesToProjects(filesOf({ ...novel, "Mine.md": "---\nbook: true\ntitle: Mine\n---\n" }), opts);
    expect(r.projects.map((p) => p.name)).toEqual(["Mine"]);
  });

  it("reads quoted cells", () => {
    expect(parseCsv('a,"b ""c"", d"\r\n"line\nbreak",e')).toEqual([["a", 'b "c", d'], ["line\nbreak", "e"]]);
  });
});
