// The `book-studio` command: argument parsing, a real build of a fixture book (free edition, KDP check),
// the example book, and the guard on action.yml so the Action and the CLI do not drift apart.

import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../scripts/cli/args";
import { run } from "../scripts/cli/main";

const fonts = join(process.cwd(), "fonts");

async function cli(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const res = await run(argv, fonts, (l) => out.push(l), (l) => err.push(l));
  return { ...res, out, err };
}

describe("parseArgs", () => {
  it("reads a build with options", () => {
    const o = parseArgs(["build", "book", "--out", "x", "--format", "epub", "--trim", "5x8", "--paper", "cream", "--strict", "--no-check"]);
    expect(o).toMatchObject({ command: "build", dir: "book", out: "x", formats: ["epub"], trim: "5x8", paper: "cream", strict: true, check: false });
  });
  it("accepts the folder without the word build", () => {
    expect(parseArgs(["book"])).toMatchObject({ command: "build", dir: "book", out: "dist", formats: ["pdf", "epub"], check: true });
  });
  it("rejects what it does not understand", () => {
    expect(parseArgs(["build"])).toHaveProperty("error");
    expect(parseArgs(["build", "a", "b"])).toHaveProperty("error");
    expect(parseArgs(["build", "a", "--wat"])).toHaveProperty("error");
    expect(parseArgs(["build", "a", "--paper", "red"])).toHaveProperty("error");
    expect(parseArgs(["build", "a", "--format", "docx"])).toHaveProperty("error");
    expect(parseArgs(["build", "a", "--out"])).toHaveProperty("error");
  });
  it("shows help and version", () => {
    expect(parseArgs([])).toMatchObject({ command: "help" });
    expect(parseArgs(["--help"])).toMatchObject({ command: "help" });
    expect(parseArgs(["-v"])).toMatchObject({ command: "version" });
  });
});

describe("book-studio build", () => {
  it("writes a KDP-checked PDF and a valid EPUB for the textbook fixture", async () => {
    const out = mkdtempSync(join(tmpdir(), "bs-cli-"));
    const r = await cli(["build", "tests/fixtures/books/textbook-en", "--out", out]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(readdirSync(out).sort()).toEqual(["textbook-tables-paperback-6x9.pdf", "textbook-tables.epub"]);
    expect(r.out.some((l) => l.includes("KDP check: the PDF passes"))).toBe(true);
    const pdf = readFileSync(join(out, "textbook-tables-paperback-6x9.pdf"));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const epub = await JSZip.loadAsync(readFileSync(join(out, "textbook-tables.epub")));
    expect(await epub.file("mimetype")!.async("string")).toBe("application/epub+zip");
  });

  it("builds the example technical book, both formats", async () => {
    const out = mkdtempSync(join(tmpdir(), "bs-cli-"));
    const r = await cli(["build", "examples/technical-book", "--out", out]);
    expect(r.code).toBe(0);
    expect(readdirSync(out)).toHaveLength(2);
  });

  it("makes only the format asked for", async () => {
    const out = mkdtempSync(join(tmpdir(), "bs-cli-"));
    const r = await cli(["build", "tests/fixtures/books/textbook-en", "--out", out, "--format", "epub"]);
    expect(r.code).toBe(0);
    expect(readdirSync(out)).toEqual(["textbook-tables.epub"]);
  });

  it("fails clearly when the folder is missing or has no book", async () => {
    expect((await cli(["build", "nope-folder"])).code).toBe(1);
    const r = await cli(["build", "fonts", "--out", mkdtempSync(join(tmpdir(), "bs-cli-"))]);
    expect(r.code).toBe(1);
    expect(r.err.join("\n")).toMatch(/No book found|is not a folder/);
  });

  it("exits 2 on a bad command line", async () => {
    expect((await cli(["build"])).code).toBe(2);
  });

  it("never reaches for Pro: the bundle entry imports no Pro-only module", () => {
    const src = readFileSync("scripts/cli/main.ts", "utf8");
    expect(src).not.toMatch(/themes-pro|a11y-report|index-terms|license/);
  });
});

describe("bad options", () => {
  const dir = "examples/technical-book";
  const go = (extra: string[]) => run(["build", dir, "--out", "/tmp/cli-bad-out", ...extra], "fonts", () => {}, () => {});
  it("rejects a trim that is not a size", async () => expect((await go(["--trim", "../../evil"])).code).toBe(1));
  it("rejects a theme that is not free", async () => expect((await go(["--theme", "nonexistent"])).code).toBe(1));
  it("says when --manifest is not in the folder", async () => expect((await go(["--manifest", "nope.md"])).code).toBe(1));
  it("refuses a value that looks like a flag", () => expect(parseArgs(["build", "x", "--out", "-x"])).toHaveProperty("error"));
});

describe("action.yml", () => {
  const action = parse(readFileSync("action.yml", "utf8")) as {
    inputs: Record<string, { default?: string }>;
    runs: { using: string; steps: { run?: string; uses?: string; env?: Record<string, string>; with?: Record<string, string> }[] };
  };

  it("is a composite action that builds, runs the CLI and uploads", () => {
    expect(action.runs.using).toBe("composite");
    const text = readFileSync("action.yml", "utf8");
    expect(text).toContain("scripts/build-cli.mjs");
    expect(text).toContain("book-studio.mjs");
    expect(action.runs.steps.some((s) => s.uses?.startsWith("actions/upload-artifact@"))).toBe(true);
  });

  it("passes inputs only through env, never inside the shell script", () => {
    for (const s of action.runs.steps) if (s.run) expect(s.run).not.toContain("${{");
  });

  it("offers an input for every CLI option", () => {
    const names = Object.keys(action.inputs);
    for (const n of ["folder", "out", "manifest", "format", "theme", "trim", "paper", "strict", "check-kdp"]) expect(names).toContain(n);
    const run = action.runs.steps.find((s) => s.run?.includes("args=("))!;
    for (const flag of ["--out", "--format", "--manifest", "--theme", "--trim", "--paper", "--strict", "--no-check"]) expect(run.run).toContain(flag);
    // every flag the action passes is one the CLI parses
    const bogus = parseArgs(["build", "x", "--manifest", "m", "--theme", "t", "--trim", "6x9", "--paper", "white", "--strict", "--no-check", "--format", "pdf", "--out", "o"]);
    expect(bogus).not.toHaveProperty("error");
  });
});
