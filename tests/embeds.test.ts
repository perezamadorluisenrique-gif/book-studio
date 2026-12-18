import { describe, expect, it } from "vitest";
import { loadBook } from "../src/engine/book";
import { inlineText, type Block } from "../src/engine/model";
import { memVault } from "./helpers/memVault";

const MANIFEST = "---\nbook: true\ntitle: T\nauthor: A\n---\n## Chapters\n1. [[One]]\n";
const text = (blocks: Block[]) => blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.inlines) : b.kind)).join("|");

describe("embedded notes", () => {
  it("bring their footnotes, kept apart from the host note's", async () => {
    const book = await loadBook(
      memVault({
        "Book.md": MANIFEST,
        "One.md": "# One\nHost[^1].\n\n![[Aside]]\n\n[^1]: Host note.\n",
        "Aside.md": "Aside[^1].\n\n[^1]: Aside note.\n",
      }),
      "Book.md",
    );
    const ch = book.chapters[0];
    expect(book.warnings).toEqual([]);
    expect(ch.notes.map((n) => [text(n.blocks), n.src.file])).toEqual([
      ["Host note.", "One.md"],
      ["Aside note.", "Aside.md"],
    ]);
    expect([...book.embeds]).toEqual(["Aside.md"]);
  });

  it("show a PDF as a boxed name, and other files that aren't notes are left out", async () => {
    const book = await loadBook(
      memVault({
        "Book.md": MANIFEST,
        "One.md": "# One\nBefore.\n\n![[Report.pdf]]\n\nAfter.\n",
        "Report.pdf": new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10]),
      }),
      "Book.md",
    );
    expect(text(book.chapters[0].blocks)).toBe("Before.|blockquote|After.");
    expect(book.chapters[0].blocks[1].kind).toBe("blockquote");
    expect(book.warnings.map((w) => [w.message, w.src?.line])).toEqual([["Report.pdf is a PDF: it shows in the book as a box with its name, and its pages are not printed.", 4]]);
    expect(book.embeds.size).toBe(0);
  });

  it("turn a PDF listed as a chapter into a chapter with its name, not its bytes", async () => {
    const book = await loadBook(
      memVault({
        "Book.md": MANIFEST.replace("[[One]]", "[[One]]\n2. [[Report.pdf]]"),
        "One.md": "# One\nBefore.\n",
        "Report.pdf": new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10]),
      }),
      "Book.md",
    );
    const last = book.chapters[book.chapters.length - 1];
    expect(last.titleText).toBe("Report");
    expect(text(last.blocks)).toBe("blockquote");
    const q = last.blocks[0];
    expect(q.kind === "blockquote" && text(q.blocks)).toBe("PDF file: Report.pdf");
  });
});
