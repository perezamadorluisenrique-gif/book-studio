import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadBook } from "../../src/engine/book";
import { addBibliography, bibliographyFiles, bibliographyText, citationStyle, removeBibliography, setCitationStyle } from "../../src/project/bibliography";
import { vaultToProjects } from "../../src/project/from-vault";
import type { Project } from "../../src/project/model";
import { createProject, setChapterBody } from "../../src/project/ops";
import { restoreSnapshot, type Snapshot } from "../../src/project/snapshots";
import { projectToVault } from "../../src/project/to-vault";
import { memVault } from "../helpers/memVault";

const enc = (s: string) => new TextEncoder().encode(s);
const BIB = "@book{roe2020, author = {Roe, Jane}, title = {Tides}, publisher = {Tiny Press}, year = 2020}";
const book = (): Project => {
  const p = createProject({ id: "p", name: "Book", now: 1 });
  return setChapterBody(p, p.chapters[0].id, "As shown [@roe2020].", 1);
};
const textOf = async (p: Project) => {
  const v = projectToVault(p);
  const b = await loadBook(v, v.bookPath);
  return { json: JSON.stringify(b.chapters), warnings: b.warnings };
};
const back = async (p: Project) => {
  const v = projectToVault(p);
  return vaultToProjects({ paths: v.paths, text: (x) => v.read(x), bytes: (x) => v.readBinary(x) }, { now: 2, newId: () => "n" });
};

describe("bibliography of a web project", () => {
  it("adds a file, cites from it and lists the reference", async () => {
    const p = addBibliography(book(), "My: refs.bib", enc(BIB), 2)!;
    expect(p.meta.bibliography).toBe("My- refs.bib");
    expect(bibliographyFiles(p)).toEqual([{ name: "My- refs.bib", count: 1, works: [{ cite: "[@roe2020]", label: "Roe, 2020, Tides" }] }]);
    const { json, warnings } = await textOf(p);
    expect(warnings.map((w) => w.message).filter((m) => !m.startsWith("No author"))).toEqual([]);
    expect(json).toContain("Roe, J. (2020)");
  });

  it("keeps several files, replaces one with the same name and removes one", async () => {
    let p = addBibliography(book(), "a.bib", enc(BIB), 2)!;
    p = addBibliography(p, "b.json", new Uint8Array(readFileSync("tests/fixtures/citations/better-csl.json")), 2)!;
    p = addBibliography(p, "A.bib", enc(BIB), 3)!;
    expect(p.meta.bibliography).toBe("A.bib, b.json");
    expect(p.assets.map((a) => a.name)).toEqual(["b.json", "A.bib"]);
    expect((await textOf(p)).json).toContain("Roe, J. (2020)");
    p = removeBibliography(p, "A.bib", 4);
    expect([p.meta.bibliography, p.assets.length]).toEqual(["b.json", 1]);
    p = removeBibliography(p, "b.json", 4);
    expect("bibliography" in p.meta).toBe(false);
  });

  it("refuses a file without references and reads one that is not UTF-8", () => {
    expect(addBibliography(book(), "a.bib", enc("hello"), 2)).toBeNull();
    expect(addBibliography(book(), "a.json", enc("{oops"), 2)).toBeNull();
    const latin = Uint8Array.from(BIB.replace("Roe", "Ruíz"), (c) => c.charCodeAt(0));
    expect(bibliographyText(addBibliography(book(), "a.bib", latin, 2)!.assets[0].data)).toContain("Ruíz");
  });

  it("changes the style, whatever the property was called", async () => {
    let p = addBibliography(book(), "a.bib", enc(BIB), 2)!;
    p = { ...p, meta: { ...p.meta, "Citation Style": "ISO 690" } };
    expect(citationStyle(p)).toBe("iso690");
    p = setCitationStyle(p, "vancouver", 3);
    expect(Object.keys(p.meta).filter((k) => /style/i.test(k))).toEqual(["citation-style"]);
    expect((await textOf(p)).json).toContain("Roe J. Tides");
  });

  it("comes back from a backup or a folder, also when it was written as a list or a wikilink", async () => {
    const r = await back(addBibliography(book(), "a.bib", enc(BIB), 2)!);
    expect([r.missing, r.skipped, r.projects[0].meta.bibliography, r.projects[0].assets.length]).toEqual([[], [], "a.bib", 1]);

    const v = memVault({ "B.md": "---\nbook: true\nbibliography:\n  - [[refs/a.bib]]\n  - gone.bib\n---\n1. [[One]]\n", "One.md": "# One\n\n[@roe2020]\n", "refs/a.bib": BIB, "other.json": "{}" });
    const paths = ["B.md", "One.md", "refs/a.bib", "other.json"];
    const f = await vaultToProjects({ paths, text: (x) => v.read(x), bytes: (x) => v.readBinary(x) }, { now: 2, newId: () => "n" });
    expect([f.missing, f.skipped, f.projects[0].meta.bibliography]).toEqual([["gone.bib"], [], "a.bib, gone.bib"]);
    expect(f.projects[0].assets.map((a) => a.name)).toEqual(["a.bib"]);
    expect(bibliographyFiles(f.projects[0])[1]).toEqual({ name: "gone.bib", count: null, works: [] });
  });

  it("keeps today's bibliography when an older version of the book is restored", () => {
    const old = book();
    const s = { id: "s", at: 1, kind: "manual", content: { ...old, meta: { ...old.meta, bibliography: "gone.bib" } } } as unknown as Snapshot;
    expect(restoreSnapshot(addBibliography(old, "a.bib", enc(BIB), 2)!, s, 3).meta.bibliography).toBe("a.bib");
    expect("bibliography" in restoreSnapshot(old, s, 3).meta).toBe(false);
  });
});
