import { describe, expect, it } from "vitest";
import { loadBook } from "../src/engine/book";
import { vaultToProjects } from "../src/project/from-vault";
import { projectToVault } from "../src/project/to-vault";

const NOTE = `---
book: true
title: B
index_terms:
  - "Lewis and Clark = the captains | the Corps"
  - "Paris, France"
editions:
  paperback: { trim: 5x8, isbn: 978-1-23456-789-7 }
  ebook: { format: epub }
---
## Chapters
1. [[C]]
`;

async function imported(note: string) {
  const files = new Map([["B.md", note], ["C.md", "# C\nText.\n"]]);
  const r = await vaultToProjects({ paths: [...files.keys()], text: async (p) => files.get(p)!, bytes: async () => new Uint8Array() }, { now: 1, newId: () => "a" });
  return r;
}

describe("index terms and editions of an imported book", () => {
  it("stay whole, and reach the engine as they were written", async () => {
    const r = await imported(NOTE);
    expect(r.skipped).toEqual([]);
    const vault = projectToVault(r.projects[0]);
    const book = await loadBook(vault, vault.bookPath);
    expect(book.meta.indexTerms).toEqual(["Lewis and Clark = the captains | the Corps", "Paris, France"]);
    expect(book.meta.editions).toEqual({ paperback: { trim: "5x8", isbn: "978-1-23456-789-7" }, ebook: { format: "epub" } });
  });

  it("are the same after a trip out to notes and back", async () => {
    const first = (await imported(NOTE)).projects[0];
    const vault = projectToVault(first);
    const again = (await imported(await vault.read(vault.bookPath))).projects[0];
    expect(again.meta["index-terms"]).toBe(first.meta["index-terms"]);
    expect(again.meta.editions).toBe(first.meta.editions);
  });
});
