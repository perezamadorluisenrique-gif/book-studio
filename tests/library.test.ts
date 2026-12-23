import { describe, expect, it } from "vitest";
import { exportLibrary, planRestore, readLibrary, type Library } from "../src/project/library";
import { createProject } from "../src/project/ops";
import { makeSnapshot } from "../src/project/snapshots";
import { exportZip, importZip } from "../src/project/zip";

function book(id: string, name: string) {
  const p = createProject({ id, name, now: 1, template: false, language: "en", firstChapterTitle: "One" });
  p.assets.push({ name: "cover.png", mime: "image/png", data: new Uint8Array([1, 2, 3]) });
  p.onboarding = 3;
  return p;
}
let n = 0;
const newId = () => `new${++n}`;
const copyName = (s: string) => `${s} (copy)`;

describe("the copy of all books", () => {
  it("brings back every book, picture, saved version and setting as it was", async () => {
    const p = book("a", "Tides");
    const lib: Library = { projects: [p], snapshots: [makeSnapshot(p, "manual", 5, "s1", "first")], prefs: { lang: "es" } };
    const back = await readLibrary(await exportLibrary(lib));
    expect(back).toEqual(lib);
  });

  it("never carries the Pro key or this browser's id", async () => {
    const prefs = { lang: "es", license: { key: "BSPRO-SECRET" }, installId: "one-browser", proSeen: "1.5.0", proEnded: true };
    const back = await readLibrary(await exportLibrary({ projects: [], snapshots: [], prefs }));
    expect(back?.prefs).toEqual({ lang: "es" });
  });

  it("is told apart from the zip of one book", async () => {
    expect(await readLibrary(await exportZip(book("a", "Tides")))).toBeNull();
  });

  it("never writes over a book that is here, and restoring twice adds nothing", () => {
    const mine = book("a", "Tides");
    const theirs = { ...book("a", "Tides"), chapters: [{ id: "c1", title: "One", body: "Older words." }] };
    const lib: Library = { projects: [theirs, book("b", "Other")], snapshots: [makeSnapshot(theirs, "manual", 5, "s1")], prefs: {} };
    const plan = planRestore([mine], lib, newId, copyName);
    expect(plan.projects.map((p) => p.name)).toEqual(["Tides (copy)", "Other"]);
    expect(plan.projects[0].id).not.toBe("a");
    expect(plan.snapshots[0].projectId).toBe(plan.projects[0].id);
    expect(planRestore([mine, ...plan.projects], lib, newId, copyName).projects).toEqual([]);
  });

  it("keeps the parts of a book in the zip of one book", async () => {
    const p = book("a", "Tides");
    p.chapters.push({ id: "c2", title: "Part Two", body: "", kind: "part" }, { id: "c3", title: "Three", body: "Words." });
    p.sections.find((s) => s.kind === "body")!.chapterIds.push("c2", "c3");
    const [back] = (await importZip(await exportZip(p), { now: 2, newId })).projects;
    expect(back.chapters.map((c) => [c.title, c.kind])).toEqual([["One", undefined], ["Part Two", "part"], ["Three", undefined]]);
  });
});
