import { describe, expect, it } from "vitest";
import { adoptOldKeys, projectKey } from "../src/web/book-keys";

const apply = (data: Record<string, unknown>, id = "p1", path = "New.md") => {
  const out = { ...data };
  for (const [k, v] of adoptOldKeys(data, id, path)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
};
const reader = (id: string, at: number, text: string) => ({ reader: { id, name: id }, at, comments: [{ text }] });

describe("what a book keeps, after its title changed", () => {
  it("is found again under the project's own name", () => {
    const kept = { id: "a", note: "Hi", readers: [reader("ana", 1, "x")], done: ["d1"] };
    const out = apply({ "readers:project:p1/Old.md": kept, "settings:project:p1/Old.md": { trim: "5x8" }, lang: "es" });
    expect(out).toEqual({ "readers:project:p1": kept, "settings:project:p1": { trim: "5x8" }, lang: "es" });
  });

  it("joins what two titles left, without losing a reader, a tick or a copy's id", () => {
    const out = apply({
      "readers:project:p1/Old.md": { id: "a", note: "Hi", readers: [reader("ana", 2, "first"), reader("ben", 1, "b")], done: ["d1"] },
      "readers:project:p1/New.md": { id: "b", note: "", readers: [reader("ana", 3, "second")], done: ["d2"] },
    });
    expect(out["readers:project:p1"]).toEqual({ id: "b", also: ["a"], note: "Hi", readers: [reader("ana", 3, "second"), reader("ben", 1, "b")], done: ["d1", "d2"] });
  });

  it("lets today's title win over an older one, even when the older one was written last", () => {
    const out = apply({ "settings:project:p1/New.md": { trim: "6x9" }, "settings:project:p1/Other.md": { trim: "5x8", theme: "memoir" } });
    expect(out).toEqual({ "settings:project:p1": { trim: "6x9", theme: "memoir" } });
  });

  it("keeps what is already in place on top of a restored older copy", () => {
    const out = apply({ "settings:project:p1": { trim: "6x9" }, "settings:project:p1/New.md": { trim: "5x8" } });
    expect(out).toEqual({ "settings:project:p1": { trim: "6x9" } });
  });

  it("leaves other books and folders alone", () => {
    const data = { "settings:project:p10/A.md": { trim: "5x8" }, "readers:folder/A.md": {}, [`settings:${projectKey("p1")}`]: {} };
    expect(adoptOldKeys(data, "p1", "New.md")).toEqual([]);
  });
});
