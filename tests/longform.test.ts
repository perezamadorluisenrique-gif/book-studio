// Longform projects (https://github.com/kevboh/longform), in the two formats the plugin saves.
import { describe, expect, it } from "vitest";
import { loadBook, type VaultSource } from "../src/engine/book";
import { longformBook } from "../src/engine/longform";
import { inlineText, type Block } from "../src/engine/model";
import { createResolver } from "../src/engine/resolve";
import { vaultToProjects, type ImportFiles } from "../src/project/from-vault";
import { joinScenes, splitHeadings } from "../src/project/from-longform";
import { projectToVault } from "../src/project/to-vault";

const vault = (files: Record<string, string>): VaultSource => ({
  read: async (p) => files[p],
  readBinary: async (p) => new TextEncoder().encode(files[p]),
  resolve: createResolver(Object.keys(files)),
  list: () => Object.keys(files),
});
const imported = (files: Record<string, string>): ImportFiles => ({
  paths: Object.keys(files),
  text: async (p) => files[p],
  bytes: async (p) => new TextEncoder().encode(files[p]),
});
const opts = () => {
  let n = 0;
  return { now: 1, newId: () => `p${++n}` };
};

function words(blocks: Block[]): string {
  return blocks
    .map((b) => (b.kind === "paragraph" || b.kind === "heading" ? inlineText(b.inlines) : b.kind === "sceneBreak" ? "***" : b.kind === "blockquote" ? words(b.blocks) : ""))
    .join(" | ");
}

// Scene notes numbered out of order on purpose: only the project's list gives the order.
const NESTED: Record<string, string> = {
  "Novel/Index.md": `---
longform:
  format: scenes
  title: The Salt Road
  draftTitle: Second draft
  workflow: Default Workflow
  sceneFolder: Scenes
  scenes:
    - Chapter 2 - Leaving
    - - Zeta opens
      - Alpha follows
    - Chapter 1 - Arriving
    - - Middle
  ignoredFiles:
    - notes*
author: Ana Ruiz
---
Free notes about the draft, which Longform never compiles.
`,
  "Novel/Scenes/Chapter 2 - Leaving.md": "",
  "Novel/Scenes/Zeta opens.md": "---\nstatus: done\n---\nZeta text.[^1]\n\n[^1]: Note of zeta.\n",
  "Novel/Scenes/Alpha follows.md": "Alpha text.[^1]\n\n[^1]: Note of alpha.\n",
  "Novel/Scenes/Chapter 1 - Arriving.md": "# Arriving\n\nOpening words.\n",
  "Novel/Scenes/Middle.md": "Middle text.\n",
  "Novel/Scenes/notes on plot.md": "Ignored.\n",
  "Novel/Scenes/Cut scene.md": "Not listed.\n",
  // A note with a scene's name elsewhere in the vault must not be taken for it.
  "Elsewhere/Zeta opens.md": "WRONG NOTE\n",
};

const PARTS: Record<string, string> = {
  "Index.md": `---
longform:
  format: scenes
  sceneFolder: /
  scenes:
    - Prologue
    - Part One
    - - Ch A
      - - scene a1
        - scene a2
      - Ch B
---
`,
  "Prologue.md": "Before.\n",
  "Part One.md": "",
  "Ch A.md": "A opens.\n",
  "scene a1.md": "A one.\n",
  "scene a2.md": "A two.\n",
  "Ch B.md": "B text.\n",
};

const SINGLE: Record<string, string> = {
  "Story.md": `---
longform:
  format: single
  title: A Short Story
  workflow: Default Workflow
tags: [draft]
---
Once upon a time.[^a]

# One

First.[^b]

\`\`\`
# not a heading
\`\`\`

# Two

Second.

[^a]: About the start.
[^b]: About the first.
    More of it.
`,
};

describe("a Longform project opened as a book", () => {
  it("follows the project's order, makes nested scenes one chapter and keeps each scene's footnotes", async () => {
    const book = await loadBook(vault(NESTED), "Novel/Index.md");
    expect(book.meta.title).toBe("The Salt Road");
    expect(book.meta.authors).toEqual(["Ana Ruiz"]);
    expect(book.chapters.map((c) => [c.titleText, c.number])).toEqual([["Chapter 2 - Leaving", 1], ["Arriving", 2]]);
    const [leaving, arriving] = book.chapters;
    expect(words(leaving.blocks)).toBe("Zeta text. | *** | Alpha text.");
    expect(leaving.notes.map((n) => words(n.blocks))).toEqual(["Note of zeta.", "Note of alpha."]);
    expect(words(arriving.blocks)).toBe("Opening words. | *** | Middle text.");
    expect(book.warnings.map((w) => w.message)).toEqual(["Not in the Longform project, so left out of the book: Cut scene"]);
    // The live preview watches the project and every scene.
    for (const path of ["Novel/Index.md", "Novel/Scenes/Middle.md"]) expect(book.embeds.has(path)).toBe(true);
  });

  it("makes parts, chapters and scenes of three levels", async () => {
    const book = await loadBook(vault(PARTS), "Index.md");
    expect(book.chapters.map((c) => `${c.type}:${c.titleText}`)).toEqual(["chapter:Prologue", "part:Part One", "chapter:Ch A", "chapter:Ch B"].map((s) => s.replace("chapter:Prologue", "prologue:Prologue")));
    expect(words(book.chapters[2].blocks)).toBe("A opens. | *** | A one. | *** | A two.");
    expect(book.warnings.map((w) => w.message)).toEqual([expect.stringMatching(/^No author/)]);
  });

  it("cuts a project of one note at its headings", async () => {
    const book = await loadBook(vault(SINGLE), "Story.md");
    expect(book.meta.title).toBe("A Short Story");
    expect(book.chapters.map((c) => c.titleText)).toEqual(["Story", "One", "Two"]);
    expect(book.chapters.map((c) => c.notes.length)).toEqual([1, 1, 0]);
    expect(book.warnings.map((w) => w.message)).toEqual([expect.stringMatching(/^No author/)]);
  });

  it("reads the project from a book note, which adds front and back matter", async () => {
    const note = longformBook("Novel/Index.md", { title: "The Salt Road", author: "A. Ruiz", language: "en" });
    const files = { ...NESTED, "Novel/The Salt Road (book).md": note.replace("## Back matter\n", "## Back matter\n\n- [[Thanks]]\n"), "Novel/Thanks.md": "Thank you.\n" };
    const book = await loadBook(vault(files), "Novel/The Salt Road (book).md");
    expect(book.meta.authors).toEqual(["A. Ruiz"]);
    expect(book.chapters.map((c) => `${c.matter}:${c.titleText}`)).toEqual(["body:Chapter 2 - Leaving", "body:Arriving", "back:Thanks"]);
  });

  it("becomes a project in the browser with all its text, and builds the same book", async () => {
    for (const files of [NESTED, PARTS, SINGLE]) {
      const index = Object.keys(files).find((p) => /longform:/.test(files[p]))!;
      const direct = await loadBook(vault(files), index);
      const before = { ...files };
      const r = await vaultToProjects(imported(files), opts());
      expect(r.projects).toHaveLength(1);
      expect(files).toEqual(before);
      const v = projectToVault(r.projects[0]);
      const kept = await loadBook(v, v.bookPath);
      const shape = (b: typeof direct) => b.chapters.map((c) => [c.type === "prologue" ? "prologue" : c.type, c.titleText === "Story" ? "Story" : c.titleText, words(c.blocks), c.notes.map((n) => words(n.blocks))]);
      expect(shape(kept)).toEqual(shape(direct));
    }
  });

  it("imports only the book note when one already names the project", async () => {
    const note = longformBook("Index.md", { title: "Parts", author: "A", language: "en" });
    const r = await vaultToProjects(imported({ ...PARTS, "Book Studio/Parts (book).md": note }), opts());
    expect(r.projects.map((p) => p.name)).toEqual(["Parts"]);
    expect(r.projects[0].meta["longform-project"]).toBeUndefined();
  });
});

describe("joining and cutting notes", () => {
  it("closes a comment or a code block a scene leaves open", () => {
    expect(joinScenes(["a %% todo", "b", "```\ncode"])).toBe("a %% todo\n%%\n\n* * *\n\nb\n\n* * *\n\n```\ncode\n```");
  });
  it("does not count a comment mark written as code", () => {
    expect(joinScenes(["type `%%` to comment", "bee"])).toBe("type `%%` to comment\n\n* * *\n\nbee");
  });
  it("does not cut at a heading inside a comment, and keeps a long footnote whole", () => {
    const note = "# One\n\ntext[^a]\n\n%%\n# old idea\n%%\n<!--\n# older\n-->\nafter\n\n# Two\n\nend\n\n[^a]: first\n\n    second";
    const pieces = splitHeadings(note)!;
    expect(pieces.map((p) => p.title)).toEqual(["One", "Two"]);
    expect(pieces[0].body).toContain("after");
    expect(pieces[0].body).toContain("[^a]: first\n\n    second");
    expect(pieces[1].body).toBe("end");
  });
  it("finds scenes whose file names spell accents apart, and the right project below the vault root", async () => {
    const files = {
      "Alpha/Index.md": "---\nlongform:\n  format: scenes\n  sceneFolder: /\n  scenes:\n    - Canción\n  ignoredFiles:\n    - draft?\n---\n",
      ["Alpha/Canción.md".normalize("NFD")]: "La la.\n",
      "Alpha/draft1.md": "x",
      "Beta/Index.md": "---\nlongform:\n  format: single\n---\nWRONG\n",
      "Book.md": "---\nbook: true\nauthor: A\nlongform-project: \"[[Writing/Alpha/Index]]\"\n---\n",
    };
    const book = await loadBook(vault(files), "Book.md");
    expect(book.chapters.map((c) => words(c.blocks))).toEqual(["La la."]);
    expect(book.warnings).toEqual([]);
  });
  it("leaves a note with one heading whole", () => {
    expect(splitHeadings("# Only\n\ntext")).toBeNull();
  });
});
