// Turns a built web app (esbuild.config.mjs production web) into the `web/` folder of the Book Studio Pro zip:
// the same files, a page that loads them from `pro/<version>/`, and pack.json with the hash of each one. The web
// app checks them after downloading (src/web/pro-pack.ts). It only packs: this repository builds the free edition.
//
//   node scripts/pro-pack.mjs <built web app> <version> <out dir>   writes <out dir>/web/… (run it from the source tree)
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The rest (guides, samples, icons, service worker) stays on the website and is the same for both editions.
const WANTED = /^(app\.js|layout-worker\.js|app\.css|studio\.css|chunks\/.+\.js|fonts\/.+\.(ttf|txt))$/;

function walk(dir, prefix = "") {
  return readdirSync(join(dir, prefix)).sort().flatMap((name) => {
    const path = prefix + name;
    return statSync(join(dir, path)).isDirectory() ? walk(dir, `${path}/`) : [path];
  });
}

/** The version of the books' storage the app was built with (src/web/store.ts). */
function dataVersion(root) {
  const m = /export const DB_VERSION = (\d+);/.exec(readFileSync(join(root, "src/web/store.ts"), "utf8"));
  if (!m) throw new Error("no DB_VERSION in src/web/store.ts");
  return Number(m[1]);
}

/**
 * @param {string} dir the built web app
 * @param {string} version the Pro version, x.y.z
 * @param {string} root the source tree it was built from
 * @returns {{ name: string, data: Buffer }[]} files of the zip, named web/…
 */
export function proPack(dir, version, root = ".") {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`bad version ${version}`);
  const files = walk(dir).filter((f) => WANTED.test(f)).map((f) => ({ name: f, data: readFileSync(join(dir, f)) }));
  let page = readFileSync(join(dir, "index.html"), "utf8");
  for (const [from, to] of [
    ['href="app.css"', `href="pro/${version}/app.css"`],
    ['href="studio.css"', `href="pro/${version}/studio.css"`],
    ['src="app.js"', `src="pro/${version}/app.js"`],
    ['<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta name="bs-pack" content="${version}" />`],
  ]) {
    if (page.split(from).length !== 2) throw new Error(`index.html must have ${from} once`);
    page = page.replace(from, to);
  }
  files.push({ name: "index.html", data: Buffer.from(page) });
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  const hashes = Object.fromEntries(files.map((f) => [f.name, createHash("sha256").update(f.data).digest("hex")]));
  files.push({ name: "pack.json", data: Buffer.from(JSON.stringify({ format: 1, product: "book-studio-pro", version, data: dataVersion(root), files: hashes })) });
  return files.map((f) => ({ name: `web/${f.name}`, data: f.data }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, version, out] = process.argv.slice(2);
  if (!out) throw new Error("usage: node scripts/pro-pack.mjs <built web app> <version> <out dir>");
  for (const { name, data } of proPack(dir, version)) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), data);
  }
}
