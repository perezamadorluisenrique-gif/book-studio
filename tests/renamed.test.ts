import { describe, expect, it } from "vitest";
import { movedKeys, renamedPath } from "../src/app/renamed";

type Data = Record<string, unknown>;

const apply = (data: Data, from: string, to: string): Data => {
  const out = { ...data };
  for (const [k, v] of movedKeys(data, from, to)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
};

const ana = { reader: { id: "ana", name: "Ana" }, at: 1 };
const kept = { id: "copy1", readers: [ana], done: ["ana|c1"] };

describe("a renamed book note", () => {
  const data: Data = {
    "readers:Books/Old.md": kept,
    "settings:Books/Old.md": { trim: "5x8" },
    "word:Books/Old.md": ["x"],
    lastBook: "Books/Old.md",
    "settings:Books/Old.md.bak.md": { trim: "6x9" },
    claim: true,
  };

  it("takes its readers, preview choices and place in the picker with it", () => {
    expect(apply(data, "Books/Old.md", "Books/New.md")).toEqual({
      "readers:Books/New.md": kept,
      "settings:Books/New.md": { trim: "5x8" },
      "word:Books/New.md": ["x"],
      lastBook: "Books/New.md",
      "settings:Books/Old.md.bak.md": { trim: "6x9" },
      claim: true,
    });
  });

  it("follows a renamed folder, also when Obsidian then reports each note in it", () => {
    const after = apply(data, "Books", "Drafts");
    expect(after["readers:Drafts/Old.md"]).toEqual(kept);
    expect(after.lastBook).toBe("Drafts/Old.md");
    expect(apply(after, "Books/Old.md", "Drafts/Old.md")).toEqual(after);
  });

  it("keeps the comments of both when the new name already had some", () => {
    const bo = { reader: { id: "bo", name: "Bo" }, at: 2 };
    const after = apply({ ...data, "readers:Books/New.md": { id: "copy0", readers: [bo], done: [] } }, "Books/Old.md", "Books/New.md");
    expect(after["readers:Books/New.md"]).toEqual({ id: "copy1", also: ["copy0"], readers: [bo, ana], done: ["ana|c1"] });
  });

  it("leaves a note that only shares the start of the name alone", () => {
    expect(renamedPath("Books/Old notes.md", "Books/Old", "Books/New")).toBeNull();
  });
});
