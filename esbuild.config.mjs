import esbuild from "esbuild";
import { builtinModules } from "node:module";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { lazyChunks } from "./scripts/lazy-chunks.mjs";

const production = process.argv[2] === "production";
const only = process.argv[3]; // "plugin" | "web" | undefined (both)
// This public repository builds the free edition. With the private Pro overlay
// copied over it (src/edition.ts then says PRO_INCLUDED = true) the default
// build is the full one: free features plus Pro, unlocked by a license key.
// BOOK_STUDIO_EDITION=community leaves Pro and licensing out of such a tree.
// Developer settings, none of them set for a release:
//   BOOK_STUDIO_PRO_PREVIEW=1       lets people try Pro without a key
//   BOOK_STUDIO_EXTRA_PUBLIC_KEYS   "kid:hex,..." extra license keys, for tests
//   PRO_LICENSE_TEST_API            e2e only: a local stand-in for the payment
//                                   service's licence endpoint (never in a release)
const proIncluded = /PRO_INCLUDED: boolean = true/.test(readFileSync("src/edition.ts", "utf8"));
const freeEdition = !proIncluded || process.env.BOOK_STUDIO_EDITION === "community";
const proPreview = !freeEdition && process.env.BOOK_STUDIO_PRO_PREVIEW === "1";
const extraKeys = process.env.BOOK_STUDIO_EXTRA_PUBLIC_KEYS ?? "";
const proLicenseTestApi = (process.env.PRO_LICENSE_TEST_API ?? "").replace(/\/+$/, "");

// The web app can open Book Studio Pro with a key from this shop. Empty until that sale opens (docs/PRO-WEB.md).
const proShop = (process.env.BOOK_STUDIO_PRO_SHOP ?? "").trim().replace(/\/$/, "");
if (proShop && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(proShop)) throw new Error(`BOOK_STUDIO_PRO_SHOP must be a plain https origin, got ${proShop}`);
// Tests build a second web app next to the real one.
const webOut = process.env.BOOK_STUDIO_WEB_OUT || "dist/web";

// JSZip's prebuilt browser file asks the page's require() for Node's
// "stream", which Obsidian reports as an error. Bundling JSZip from its source
// instead lets the request resolve here, to an empty module: the stream API is
// one we don't use.
const noNodeStream = {
  name: "no-node-stream",
  setup(build) {
    build.onResolve({ filter: /^stream$/ }, () => ({ path: "stream", namespace: "empty" }));
    build.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "module.exports = {};" }));
  },
};

// JSZip pulls in two scheduling polyfills for old browsers ("setimmediate" and
// "lie", which wraps "immediate"). They create script elements and call
// new Function at runtime, which Obsidian's review flags. Every engine we run
// on has Promise, so "lie" becomes the native one, and "setimmediate" becomes
// a timer-based setImmediate for the platforms (mobile) that lack it.
const noLegacyPolyfills = {
  name: "no-legacy-polyfills",
  setup(build) {
    build.onResolve({ filter: /^(lie|setimmediate)$/ }, (args) => ({ path: args.path, namespace: "polyfill" }));
    build.onLoad({ filter: /^lie$/, namespace: "polyfill" }, () => ({ contents: "module.exports = Promise;" }));
    build.onLoad({ filter: /^setimmediate$/, namespace: "polyfill" }, () => ({
      contents: "if (!globalThis.setImmediate) globalThis.setImmediate = (fn, ...args) => setTimeout(fn, 0, ...args);",
    }));
  },
};

// The program of the readers' copy (src/web/reader/): the app writes it into each copy it makes, with the hash the
// copy's content policy allows. The page read/ of the web app has the same program for phones.
async function reader(entry) {
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, format: "iife", target: "es2020", charset: "ascii", minify: production, logLevel: "warning" });
  return out.outputFiles[0].text;
}
// In a page, "</" would close the script element and "<!--" would open a comment.
const readerJs = (await reader("src/web/reader/embed.ts")).trim().replace(/<\/(?=script)/gi, "<\\/").replace(/<!--/g, "<\\!--");
const readerCss = esbuild.transformSync(readFileSync("src/web/reader/reader.css", "utf8"), { loader: "css", minify: production }).code;
const readerClient = { js: readerJs, hash: createHash("sha256").update(readerJs).digest("base64"), css: readerCss };

async function writeReaderPage() {
  mkdirSync(`${webOut}/read`, { recursive: true });
  writeFileSync(`${webOut}/read/read.js`, await reader("src/web/reader/page.ts"));
  writeFileSync(`${webOut}/read/read.css`, readerCss);
  for (const f of ["index.html", "sw.js"]) cpSync(`src/web/reader/${f}`, `${webOut}/read/${f}`);
}

const common = {
  plugins: [noNodeStream, noLegacyPolyfills],
  alias: { jszip: "jszip/lib/index.js" },
  bundle: true,
  target: "es2020",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  minify: production,
  treeShaking: true,
  define: {
    __FREE_EDITION__: JSON.stringify(freeEdition),
    __PRO_PREVIEW__: JSON.stringify(proPreview),
    __EXTRA_PUBLIC_KEYS__: JSON.stringify(extraKeys),
    // The whole e2e configuration lives here, so a release build has none of it.
    __PRO_LICENSE_TEST__: JSON.stringify(proLicenseTestApi ? { provider: "polar", accountId: "e2e-org", productId: "e2e-benefit", apiBase: proLicenseTestApi } : null),
    __PRO_SHOP__: JSON.stringify(""),
    // The web app's Pro tip leads to the shop; the plugin keeps the page in pro-hint.ts.
    __WEB_PRO_PAGE__: JSON.stringify(""),
    __READER_CLIENT__: JSON.stringify(readerClient),
    // Where a phone opens a readers' copy. The web app has the page next to itself.
    __READER_PAGE__: JSON.stringify("https://perezamadorluisenrique-gif.github.io/book-studio/read/"),
    __VERSION__: JSON.stringify(JSON.parse(readFileSync("manifest.json", "utf8")).version),
  },
  loader: { ".ttf": "binary" },
};

const plugin = {
  ...common,
  entryPoints: ["src/obsidian/main.ts"],
  format: "cjs",
  outfile: "main.js",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules.filter((m) => m !== "stream")],
};

// The web app splits off what only some books need (the hyphenation patterns of each language) into chunks
// that load when a book asks for them; the service worker keeps them for offline use.
const web = {
  ...common,
  define: { ...common.define, __READER_PAGE__: JSON.stringify(""), __PRO_SHOP__: JSON.stringify(proShop), __WEB_PRO_PAGE__: JSON.stringify("https://plugins.bolsterfy.com/plugins/book-studio-pro") },
  entryPoints: { app: "src/web/main.ts", "layout-worker": "src/web/layout-worker.ts" },
  format: "esm",
  splitting: true,
  outdir: webOut,
  chunkNames: "chunks/[name]-[hash]",
  metafile: true,
};

// Mermaid (only books with diagrams load it) is cached on first use, not at install.
const isLazy = (entryPoint) => entryPoint.includes("node_modules/mermaid/");

function listFiles(dir, root = dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listFiles(p, root, out);
    else out.push(relative(root, p).split(sep).join("/"));
  }
  return out;
}

// The studio's styles; a Pro tree adds src/app/pro.css (its own screens) to the end when the edition is full.
function studioCss() {
  const pro = "src/app/pro.css";
  return readFileSync("src/app/studio.css", "utf8") + (!freeEdition && existsSync(pro) ? `\n${readFileSync(pro, "utf8")}` : "");
}

function copyWebStatic() {
  mkdirSync(webOut, { recursive: true });
  // A new web address is switched on from outside (repository variables in pages.yml), never here:
  // BOOK_STUDIO_SITE_URL is the address search engines should keep; MOVED_TO (old address) and
  // MOVED_FROM (new address) turn on the hand-over of books (src/web/move.ts).
  const page = readFileSync("src/web/index.html", "utf8");
  const site = process.env.BOOK_STUDIO_SITE_URL;
  writeFileSync(`${webOut}/index.html`, site ? page.replaceAll("https://perezamadorluisenrique-gif.github.io/book-studio/", site) : page);
  const move = { to: process.env.BOOK_STUDIO_MOVED_TO || undefined, from: process.env.BOOK_STUDIO_MOVED_FROM || undefined };
  writeFileSync(`${webOut}/move.json`, JSON.stringify(move));
  cpSync("src/web/app.css", `${webOut}/app.css`);
  writeFileSync(`${webOut}/licenses.txt`, licences());
  writeFileSync(`${webOut}/studio.css`, studioCss());
  cpSync("src/web/app.webmanifest", `${webOut}/app.webmanifest`);
  cpSync("src/web/icons", `${webOut}/icons`, { recursive: true, filter: (src) => !src.endsWith(".svg") });
  cpSync("sample", `${webOut}/sample`, { recursive: true });
  // The browser can't list a folder over HTTP, so the sample ships its file list.
  for (const book of readdirSync("sample")) {
    const dir = join("sample", book);
    if (statSync(dir).isDirectory()) writeFileSync(join(`${webOut}/sample`, book, "files.json"), JSON.stringify(listFiles(dir).sort(), null, 1));
  }
  // The web app fetches fonts on demand instead of inlining them like the plugin does.
  cpSync("fonts", `${webOut}/fonts`, { recursive: true, filter: (src) => !src.endsWith(".txt") || src.endsWith("OFL.txt") });
}

// The licences that travel with the app (MIT and OFL ask for their text in every copy), as one file of the
// site, so no page needs a link to the source repository.
function licences() {
  const out = [`Book Studio\n\n${readFileSync("LICENSE", "utf8").trim()}`, `Fonts\n\n${readFileSync("fonts/OFL.txt", "utf8").trim()}`];
  for (const name of Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies)) {
    const dir = join("node_modules", name);
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
    const id = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).license;
    out.push(`${name} (${id})\n\n${file ? readFileSync(join(dir, file), "utf8").trim() : ""}`.trim());
  }
  return `${out.join(`\n\n${"-".repeat(72)}\n\n`)}\n`;
}

// The offline copy: the page, the app, its styles, its icons and the fonts. The cache name carries a hash of
// those files, so each build replaces the old copy. The guides and the sample books are not part of it.
function writeServiceWorker(lazy) {
  const chunks = existsSync(`${webOut}/chunks`) ? listFiles(`${webOut}/chunks`).map((f) => `chunks/${f}`).filter((f) => !lazy.includes(f)) : [];
  const files = ["app.js", "layout-worker.js", ...chunks, "app.css", "studio.css", "app.webmanifest", ...listFiles(`${webOut}/icons`).map((f) => `icons/${f}`), ...listFiles(`${webOut}/fonts`).filter((f) => f.endsWith(".ttf")).map((f) => `fonts/${f}`)].sort();
  const hash = createHash("sha256");
  for (const f of ["index.html", ...files]) hash.update(f).update(readFileSync(join(webOut, f)));
  const list = ["./", "index.html", ...files];
  const sw = readFileSync("src/web/sw.js", "utf8").replace("__BUILD__", hash.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify(list)).replace("__LAZY__", JSON.stringify(lazy)).replace("__PRO__", JSON.stringify(proShop !== ""));
  writeFileSync(`${webOut}/sw.js`, sw);
}

// Obsidian loads a plugin's styles from styles.css next to main.js.
function copyPluginStatic() {
  writeFileSync("styles.css", studioCss());
}

const targets = [];
if (!only || only === "plugin") targets.push(plugin);
if (!only || only === "web") {
  rmSync(webOut, { recursive: true, force: true });
  targets.push(web);
}

if (production) {
  const results = await Promise.all(targets.map((t) => esbuild.build(t)));
  if (!only || only === "web") {
    copyWebStatic();
    await writeReaderPage();
    writeServiceWorker(lazyChunks(results[targets.indexOf(web)].metafile, Object.values(web.entryPoints), isLazy, web.outdir));
  }
  if (!only || only === "plugin") copyPluginStatic();
} else {
  if (!only || only === "web") {
    copyWebStatic();
    await writeReaderPage();
  }
  if (!only || only === "plugin") copyPluginStatic();
  for (const t of targets) {
    const ctx = await esbuild.context(t);
    await ctx.watch();
  }
}
