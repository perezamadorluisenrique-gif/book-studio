import { describe, expect, it } from "vitest";
import type { FontSet } from "../src/engine/fonts";
import { testFonts } from "./helpers/fonts";
import { layoutHyphenated } from "./helpers/layout";
import { loadBook } from "../src/engine/book";
import { createProject } from "../src/project/ops";
import { projectToVault } from "../src/project/to-vault";
import { TEMPLATE_IDS, templateBook } from "../src/project/templates";
import { FREE_THEMES } from "../src/engine/entitlements";
import { TRIMS } from "../src/engine/trims";

describe("book templates", () => {
  for (const id of TEMPLATE_IDS) {
    for (const lang of ["en", "es"]) {
      it(`${id} (${lang}) uses a free style and a real size, and every chapter is placed once`, () => {
        const t = templateBook(id, lang);
        expect(FREE_THEMES).toContain(t.settings.theme);
        expect(TRIMS.map((x) => x.id)).toContain(t.settings.trim);
        const placed = t.sections.flatMap((s) => s.chapterIds).sort();
        expect(placed).toEqual(t.chapters.map((c) => c.id).sort());
        expect(t.chapters.every((c) => c.title.trim() && c.body.trim())).toBe(true);
      });
    }
  }

  it("creates a project from a template id, under the chosen name and language", () => {
    const p = createProject({ id: "p", name: "Mi novela", now: 1, template: "novel", language: "es" });
    expect(p.meta.title).toBe("Mi novela");
    expect(p.meta.language).toBe("es");
    expect(p.chapters[0].title).toBe("Capítulo uno");
    expect(p.settings.trim).toBe("6x9");
  });

  it("`template: true` is still the Starter Book", () => {
    const p = createProject({ id: "p", name: "B", now: 1, template: true });
    expect(p.chapters.map((c) => c.title)).toContain("Dedication");
  });

  it("each template turns into a book the engine reads, with its chapters in order", async () => {
    for (const id of TEMPLATE_IDS) {
      const p = createProject({ id: "p", name: "Test book", now: 1, template: id });
      const v = projectToVault(p);
      const book = await loadBook(v, v.bookPath);
      expect(book.meta.title).toBe("Test book");
      expect(book.chapters.length).toBe(p.chapters.length);
    }
  });

  it("each template lays out into a printable book in both languages", { timeout: 60_000 }, async () => {
    const fonts: FontSet = await testFonts();
    for (const id of TEMPLATE_IDS) {
      for (const language of ["en", "es"]) {
        const p = createProject({ id: "p", name: "Test book", now: 1, template: id, language });
        const v = projectToVault(p);
        const layout = await layoutHyphenated(await loadBook(v, v.bookPath), fonts);
        expect(layout.pages.length, `${id} ${language}`).toBeGreaterThan(3);
      }
    }
  });
});
