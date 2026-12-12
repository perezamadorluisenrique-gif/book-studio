// Footnotes as people write them in Obsidian (book-studio#78: "the footnote text is completely missing").
// Every case puts the word NOTETEXT only in a note, and checks that it reaches the PDF (endnotes and page
// foot), the EPUB and the Word export, with nothing of the Markdown syntax left over.
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBook, exportEpub } from "../src/app/pipeline";
import type { FontSet } from "../src/engine/fonts";
import type { TextDraw } from "../src/engine/layout/types";
import { projectToDocx } from "../src/project/export-docx";
import { importText, projectFromImport } from "../src/project/import-text";
import { testFonts } from "./helpers/fonts";
import { memVault } from "./helpers/memVault";

let fonts: FontSet;
beforeAll(async () => {
  fonts = await testFonts();
});

const CASES: Record<string, string> = {
  "definition at the end of the note": "A claim.[^1]\n\nMore text.\n\n[^1]: NOTETEXT one.",
  "definition right under the paragraph": "A claim.[^1]\n[^1]: NOTETEXT one.",
  "named note": "A claim.[^source-a]\n\n[^source-a]: NOTETEXT one.",
  "definition indented by up to three spaces": "A claim.[^1]\n\n   [^1]: NOTETEXT one.",
  "note with several paragraphs": "A claim.[^1]\n\n[^1]: NOTETEXT one.\n\n    NOTETEXT2 is the second paragraph.",
  "marker in a table cell": "| A | B |\n|---|---|\n| cell[^1] | x |\n\n[^1]: NOTETEXT one.",
  "marker in a list": "- item[^1]\n- two\n\n[^1]: NOTETEXT one.",
  "marker in a callout": "> [!note] Title\n> body[^1]\n\n[^1]: NOTETEXT one.",
  "wikilink, formula and highlight inside the note": "A claim.[^1]\n\n[^1]: See [[Other]] and $x^2$ and ==NOTETEXT==.",
  "inline note with a link": "A claim.^[See [a site](https://example.org) for NOTETEXT.]",
  "inline note with a wikilink": "A claim.^[See [[Other]] for NOTETEXT.]",
  "Mermaid comment inside a callout": "A claim.[^1]\n\n> [!info]\n> ```mermaid\n> %% a Mermaid comment\n> flowchart TB\n> A-->B\n> ```\n\n[^1]: NOTETEXT one.",
  "two percent signs in a code span": "Use `50%%` here.[^1]\n\n[^1]: NOTETEXT one.",
};

function vault(body: string, footnotes: "end" | "page", extra: Record<string, string> = {}) {
  return memVault({
    "Book.md": `---\nbook: true\ntitle: Notes\nauthor: Ada Writer\nfootnotes: ${footnotes}\n---\n## Chapters\n1. [[One]]\n`,
    "One.md": `# One\n\n${body}\n`,
    "Other.md": "Other note.",
    ...extra,
  });
}

const pageText = (draws: { kind: string }[]) =>
  draws
    .filter((d): d is TextDraw => d.kind === "text")
    .map((d) => d.text)
    .join(" ");

describe("footnotes written the Obsidian way", () => {
  for (const [name, body] of Object.entries(CASES)) {
    for (const footnotes of ["end", "page"] as const) {
      it(`${name}: the note prints (${footnotes})`, async () => {
        const b = await buildBook(vault(body, footnotes), "Book.md", fonts);
        const all = b.layout.pages.map((p) => pageText(p.draws)).join(" ");
        expect(all).toContain("NOTETEXT");
        if (body.includes("NOTETEXT2")) expect(all).toContain("NOTETEXT2");
        // No Markdown or Obsidian syntax is left in print (the cases with %% print it as code, on purpose).
        expect(all).not.toMatch(body.includes("%%") ? /\[\^|\^\[|\[\[|\]\]|==/ : /\[\^|\^\[|\[\[|\]\]|==|%%|\$/);
        expect(b.book.warnings.map((w) => w.message).join("\n")).not.toMatch(/no definition/);
      });
    }
  }

  it("keeps the notes in the EPUB", async () => {
    for (const [name, body] of Object.entries(CASES)) {
      const b = await buildBook(vault(body, "end"), "Book.md", fonts);
      const zip = await JSZip.loadAsync((await exportEpub(b, fonts, "free", { claim: false })).data);
      let xhtml = "";
      for (const f of Object.keys(zip.files).filter((f) => f.endsWith(".xhtml"))) xhtml += await zip.file(f)!.async("string");
      expect(xhtml, name).toContain("NOTETEXT");
      expect(xhtml.replace(/<[^>]+>/g, ""), name).not.toMatch(/\[\^|\^\[|\[\[/);
    }
  });

  it("keeps the notes in the Word export", async () => {
    for (const [name, body] of Object.entries(CASES)) {
      const p = projectFromImport(importText(`# One\n\n${body}\n`), { id: "p1", now: 0 });
      const zip = await JSZip.loadAsync(await projectToDocx(p));
      const notes = (await zip.file("word/footnotes.xml")?.async("string")) ?? "";
      expect(notes, name).toContain("NOTETEXT");
    }
  });

  it("keeps the notes of an embedded note, also when only one of its sections is embedded", async () => {
    const extra = { "Inner.md": "# Intro\n\nInner claim.[^1]\n\n# Other part\n\nNot embedded.\n\n[^1]: NOTETEXT one.\n" };
    for (const target of ["Inner", "Inner#Intro"]) {
      const b = await buildBook(vault(`Host text.\n\n![[${target}]]`, "page", extra), "Book.md", fonts);
      expect(b.layout.pages.map((p) => pageText(p.draws)).join(" "), target).toContain("NOTETEXT");
    }
  });

  it("says so when a footnote sits on a chapter title, which can't print", async () => {
    const b = await buildBook(
      memVault({
        "Book.md": "---\nbook: true\ntitle: Notes\nauthor: Ada Writer\n---\n## Chapters\n1. [[One]]\n",
        "One.md": "# One[^1]\n\nBody.\n\n[^1]: NOTETEXT one.\n",
      }),
      "Book.md",
      fonts,
    );
    expect(b.book.warnings.map((w) => w.message)).toContain("A footnote on a chapter title can't be printed; move its [^…] marker into the text.");
  });
});
