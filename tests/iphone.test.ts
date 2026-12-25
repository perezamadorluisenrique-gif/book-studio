import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// iPhones before iOS 16.4 cannot read a regular expression with a lookbehind. One anywhere in main.js is
// a syntax error there: the whole plugin does not load, not only the part that uses it.
test("no lookbehind in the source, so Book Studio loads on older iPhones", () => {
  const src = join(import.meta.dirname, "..", "src");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(20);
  for (const name of files) expect(readFileSync(join(src, name), "utf8"), name).not.toMatch(/\(\?<[=!]/);
});
