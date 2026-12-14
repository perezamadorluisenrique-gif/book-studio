import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBook, exportEpub } from "../src/app/pipeline";
import { writeEpub } from "../src/engine/epub";
import type { FontSet } from "../src/engine/fonts";
import { settingsFromFrontmatter } from "../src/engine/manifest";
import { DEFAULT_SETTINGS } from "../src/engine/model";
import { EASY_LEADING, EASY_MIN_SIZE, THEMES, resolveTheme } from "../src/engine/themes";
import { testFonts } from "./helpers/fonts";
import { memVault } from "./helpers/memVault";

let fonts: FontSet;
const files = {
  "Book.md": "---\nbook: true\ntitle: Small Book\nauthor: Ada Writer\nlanguage: en\n---\n## Chapters\n1. [[One]]\n",
  "One.md": "# One\n\nA first paragraph with *emphasis* in it.\n\n" + Array.from({ length: 160 }, (_, i) => `Paragraph ${i} has some words, a few commas, and a sentence that runs long enough to wrap across the line. `.repeat(3)).join("\n\n") + "\n",
};

beforeAll(async () => {
  fonts = await testFonts();
});

describe("easy reading edition", () => {
  it("reads the front matter key and its aliases", () => {
    expect(settingsFromFrontmatter({ "easy-read": true }, DEFAULT_SETTINGS).easyRead).toBe(true);
    expect(settingsFromFrontmatter({ dyslexia: "yes" }, DEFAULT_SETTINGS).easyRead).toBe(true);
    expect(settingsFromFrontmatter({}, DEFAULT_SETTINGS).easyRead).toBeUndefined();
  });

  it("changes the style to one family, wide leading, ragged right, no italics or drop caps, whatever the style", () => {
    for (const id of ["classic", "modern", "elegant", "textbook"]) {
      const off = resolveTheme({ ...DEFAULT_SETTINGS, theme: id });
      const on = resolveTheme({ ...DEFAULT_SETTINGS, theme: id, easyRead: true });
      expect(off.easy).toBeUndefined();
      expect(on.easy).toBe(true);
      expect(on.body).toMatchObject({ family: "atkinson", justify: false, hyphenate: false, blockParagraphs: true, indent: 0 });
      expect(on.body.size).toBeGreaterThanOrEqual(EASY_MIN_SIZE);
      expect(on.body.leading / on.body.size).toBeGreaterThanOrEqual(EASY_LEADING - 0.02);
      expect(on.firstParagraph.dropCap).toBe(0);
      for (const s of [on.chapter.title, on.heading2, on.heading3, on.runningHead, on.titlePage.title]) {
        expect(s).toMatchObject({ family: "atkinson", italic: false, smallCaps: false, uppercase: false });
      }
    }
  });

  it("keeps a size the person chose when it is already large enough", () => {
    const t = resolveTheme({ ...DEFAULT_SETTINGS, theme: "large-print", easyRead: true, style: { size: 18 } });
    expect(t.body.size).toBe(18);
    expect(THEMES.find((x) => x.id === "large-print")!.body.size).toBe(16);
  });

  it("makes the PDF longer and turns the justification off", async () => {
    const plain = await buildBook(memVault(files), "Book.md", fonts);
    const easy = await buildBook(memVault(files), "Book.md", fonts, { easyRead: true });
    expect(easy.layout.pages.length).toBeGreaterThan(plain.layout.pages.length);
    expect(easy.book.settings.easyRead).toBe(true);
  });

  it("sets emphasis in bold in the PDF instead of italics", async () => {
    const easy = await buildBook(memVault(files), "Book.md", fonts, { easyRead: true });
    const faces = new Set(easy.layout.pages.flatMap((p) => p.draws.filter((d) => d.kind === "text").map((d) => (d as { face: string }).face)));
    expect([...faces].some((f) => /Italic/i.test(f))).toBe(false);
    expect([...faces].some((f) => /Atkinson/i.test(f))).toBe(true);
  });

  it("writes an EPUB that embeds Atkinson, spaces letters and words, and keeps the accessibility metadata", async () => {
    const easy = await buildBook(memVault(files), "Book.md", fonts, { easyRead: true });
    const { data } = await exportEpub(easy, fonts, "free", { claim: true });
    const zip = await JSZip.loadAsync(data);
    const names = Object.keys(zip.files);
    expect(names.filter((n) => n.includes("Atkinson")), names.join(",")).not.toEqual([]);
    const css = await zip.file(names.find((n) => n.endsWith(".css"))!)!.async("string");
    expect(css).toContain("Atkinson Hyperlegible");
    expect(css).toContain("letter-spacing: 0.03em");
    expect(css).toContain("word-spacing");
    expect(css).toContain("text-align: left");
    expect(css).not.toMatch(/text-align: justify/);
    expect(css).toMatch(/em, i, cite \{ font-weight: bold; \}/);
    const opf = await zip.file("EPUB/package.opf")!.async("string");
    expect(opf).toContain("schema:accessibilityFeature");
  });

  it("leaves the normal EPUB without the easy reading rules", async () => {
    const plain = await buildBook(memVault(files), "Book.md", fonts);
    const zip = await JSZip.loadAsync(await writeEpub(plain.book, { accessiblePack: false }));
    const css = await zip.file(Object.keys(zip.files).find((n) => n.endsWith(".css"))!)!.async("string");
    expect(css).not.toContain("word-spacing");
  });
});
