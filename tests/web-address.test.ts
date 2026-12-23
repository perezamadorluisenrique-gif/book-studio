/// <reference types="node" />
// The app's own address (docs/DOMAIN-MOVE.md) must show nothing that carries the account's name: no link to
// github.io or to the repository. And until Pro is sold for the web app, no page offers to open it there.
// Builds the real web app twice, so it is slow.

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ADDRESS = "https://books.plugins.bolsterfy.com/";
const OLD = "https://perezamadorluisenrique-gif.github.io/book-studio/";

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else out.push(p);
  }
  return out;
}

function build(shop: string): string {
  const out = mkdtempSync(join(tmpdir(), "bs-address-"));
  const env = { ...process.env, BOOK_STUDIO_SITE_URL: ADDRESS, BOOK_STUDIO_MOVED_FROM: OLD, BOOK_STUDIO_WEB_OUT: out, BOOK_STUDIO_PRO_SHOP: shop };
  execFileSync("node", ["esbuild.config.mjs", "production", "web"], { env, stdio: "pipe" });
  // The sample downloads are built apart and hold only the two public-domain books.
  mkdirSync(join(out, "downloads"), { recursive: true });
  const books = ["oz", "leyendas"].map((id) => ({ id, title: id, author: "A", trim: "6x9", pages: 1, files: ["pdf", "epub", "zip"].map((kind) => ({ kind, name: `${id}.${kind}`, bytes: 1 })) }));
  writeFileSync(join(out, "downloads", "downloads.json"), JSON.stringify(books));
  execFileSync("node", ["scripts/site.mjs", out], { env, stdio: "pipe" });
  return out;
}

describe("the app at its own address", () => {
  const closed = build("");

  it("names the account nowhere a person can see (move.json only says which old page may send books)", () => {
    const named = files(closed)
      .filter((f) => /perezamadorluisenrique/i.test(readFileSync(f, "latin1")))
      .map((f) => relative(closed, f));
    expect(named).toEqual(["move.json"]);
    expect(readFileSync(join(closed, "licenses.txt"), "utf8")).toMatch(/MIT License[\s\S]*SIL OPEN FONT LICENSE/);
    expect(existsSync(join(closed, "en", "help", "index.html"))).toBe(true);
  });

  it("offers Pro in the web app only when the build names a shop", () => {
    const page = (dir: string, path: string) => readFileSync(join(dir, path, "index.html"), "utf8");
    for (const path of ["en", "es"]) expect(page(closed, path)).not.toContain('class="plan plan-pro"');
    expect(page(closed, "en/help")).toContain("plugin for Obsidian");
    expect(page(closed, "en/help")).not.toContain("/contact");
    const open = build("https://plugins.bolsterfy.com");
    expect(page(open, "en")).toContain('class="plan plan-pro"');
    expect(page(open, "es")).toContain("?ref=guide-home");
    expect(page(open, "en/help")).toContain("Pro key");
    expect(page(open, "en/help")).not.toContain("plugin for Obsidian");
  });

  it("sends a ref the shop accepts from every page", () => {
    const refs = files(closed).filter((f) => f.endsWith(".html")).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/plugins\/book-studio-pro\?ref=([^"]+)"/g)].map((m) => m[1]));
    expect(refs.length).toBeGreaterThan(5);
    for (const ref of refs) expect(ref).toMatch(/^guide-[a-z0-9-]{1,34}$/);
  });
});
