import { describe, expect, it } from "vitest";
import { PRO_INCLUDED } from "../src/edition";
import { epubBlockers, printBlockers } from "../src/engine/entitlements";
import { loadBook } from "../src/engine/book";
import { settingsFromFrontmatter } from "../src/engine/manifest";
import { memVault } from "./helpers/memVault";

const vault = (translation: string) =>
  memVault({
    "Book.md": `---\nbook: true\ntitle: The Fox\nlanguage: en\ntranslation: ${translation}\n---\n1. [[One]]\n`,
    "One.md": "A fox saw some grapes.",
    "Libro.md": "---\nbook: true\ntitle: La zorra\nlanguage: es\n---\n1. [[Uno]]\n",
    "Uno.md": "Una zorra vio unas uvas.",
  });
const SAYS = /part of Book Studio Pro\. Only this book's own text/;

describe("a book that names its translation", () => {
  it("reads the link with and without quotes, and keeps the one chosen in the studio", () => {
    expect(settingsFromFrontmatter({ translation: "[[Libro]]" }).translation).toBe("[[Libro]]");
    expect(settingsFromFrontmatter({ translation: [["Libro"]] }).translation).toBe("[[Libro]]");
    expect(settingsFromFrontmatter({}).translation).toBeUndefined();
  });

  it("needs Pro to export", () => {
    const settings = { theme: "classic", trim: "6x9" };
    expect(printBlockers("free", settings, { bilingual: true }).map((b) => b.feature)).toEqual(["bilingual"]);
    expect(epubBlockers("free", settings, { bilingual: true }).map((b) => b.feature)).toEqual(["bilingual"]);
    expect(printBlockers("pro", settings, { bilingual: true })).toEqual([]);
  });

  it.runIf(!PRO_INCLUDED)("prints its own text in the free edition and says why", async () => {
    const book = await loadBook(vault('"[[Libro]]"'), "Book.md");
    expect(book.translation).toBeUndefined();
    expect(book.chapters).toHaveLength(1);
    expect(book.warnings.filter((w) => SAYS.test(w.message))).toHaveLength(1);
  });

  it.runIf(!PRO_INCLUDED)("leaves a property of the person's own alone", async () => {
    const book = await loadBook(vault("Jane Doe"), "Book.md");
    expect(book.warnings.filter((w) => SAYS.test(w.message))).toEqual([]);
  });
});
