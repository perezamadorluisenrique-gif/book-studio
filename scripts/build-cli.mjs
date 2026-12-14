// Builds the `book-studio` command into out/cli/, a folder you can `npm pack` or run directly:
//   node scripts/build-cli.mjs && node out/cli/book-studio.mjs build sample/oz --out out/oz
// One bundled file (no install-time dependencies) plus the fonts it lays books out with.
// Free edition only: this public repository has no Pro code, and the bundle never loads any.
import esbuild from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const out = "out/cli";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await esbuild.build({
  entryPoints: ["scripts/cli/bin.ts"],
  outfile: `${out}/book-studio.mjs`,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  minify: true,
  logLevel: "warning",
  banner: { js: "#!/usr/bin/env node\nimport{createRequire}from'node:module';const require=createRequire(import.meta.url);" },
  alias: { jszip: "jszip/lib/index.js" },
  define: {
    __FREE_EDITION__: "true",
    __PRO_PREVIEW__: "false",
    __EXTRA_PUBLIC_KEYS__: '""',
    __PRO_LICENSE_TEST__: "null",
    __VERSION__: JSON.stringify(manifest.version),
  },
  loader: { ".ttf": "binary" },
});

cpSync("fonts", `${out}/fonts`, { recursive: true });
cpSync("LICENSE", `${out}/LICENSE`);
cpSync("scripts/cli/README.md", `${out}/README.md`);
writeFileSync(
  `${out}/package.json`,
  `${JSON.stringify(
    {
      name: "book-studio",
      version: manifest.version,
      description: "Turn a folder of Markdown into a KDP print PDF and an EPUB 3 from the command line. Free edition, runs on your machine.",
      keywords: ["kdp", "epub", "pdf", "markdown", "book", "ebook", "publishing"],
      license: "MIT",
      author: "Siulved54",
      type: "module",
      bin: { "book-studio": "book-studio.mjs" },
      files: ["book-studio.mjs", "fonts", "README.md", "LICENSE"],
      engines: { node: ">=22" },
      repository: { type: "git", url: "git+https://github.com/perezamadorluisenrique-gif/book-studio.git" },
    },
    null,
    2,
  )}\n`,
);
console.log(`CLI built in ${out}`);
