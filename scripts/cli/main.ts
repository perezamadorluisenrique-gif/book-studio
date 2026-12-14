// `book-studio build <folder>`: the free edition's PDF and EPUB from the command line,
// through the same pipeline as the plugin and the web app. Free edition only; no Pro code.

import { FREE_THEMES } from "../../src/engine/entitlements";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBook, ebookBlockers, exportEpub, exportPdf, pdfBlockers } from "../../src/app/pipeline";
import { VERSION } from "../../src/config";
import { FontSet } from "../../src/engine/fonts";
import { isManifestFrontmatter } from "../../src/engine/manifest";
import { splitFrontmatter } from "../../src/engine/markdown";
import type { BookSettings } from "../../src/engine/model";
import { fsVault } from "../../tests/helpers/fsVault";
import { checkKdpPdf } from "../kdp-check";
import { parseArgs, USAGE } from "./args";

export interface RunResult {
  code: number;
  files: string[];
}

/** `fontsDir` is where the bundled .ttf files live; `log` receives one line at a time. */
export async function run(argv: string[], fontsDir: string, log: (line: string) => void, err: (line: string) => void): Promise<RunResult> {
  const opts = parseArgs(argv);
  if ("error" in opts) {
    err(opts.error);
    return { code: 2, files: [] };
  }
  if (opts.command === "version") {
    log(VERSION);
    return { code: 0, files: [] };
  }
  if (opts.command === "help") {
    log(USAGE);
    return { code: 0, files: [] };
  }
  const gh = process.env.GITHUB_ACTIONS === "true";
  const esc = (m: string): string => m.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const problems: string[] = [];
  const warn = (msg: string): void => {
    log(gh ? `::warning::${esc(msg)}` : `  warning: ${msg}`);
    problems.push(msg);
  };
  const fail = (msg: string): RunResult => {
    err(gh ? `::error::${esc(msg)}` : `Error: ${msg}`);
    return { code: 1, files: [] };
  };

  if (!existsSync(opts.dir) || !statSync(opts.dir).isDirectory()) return fail(`${opts.dir} is not a folder.`);
  const vault = fsVault(opts.dir);
  const manifest =
    opts.manifest ?? vault.paths.find((p) => p.endsWith(".md") && isManifestFrontmatter(splitFrontmatter(readFileSync(join(opts.dir, p), "utf8")).frontmatter));
  if (opts.manifest && !vault.paths.includes(opts.manifest)) {
    return fail(`The note ${opts.manifest} is not in ${opts.dir}. --manifest is a path relative to the book folder.`);
  }
  if (!manifest || !vault.paths.includes(manifest)) {
    return fail(`No book found in ${opts.dir}. Add \`book: true\` to the frontmatter of the note that lists the chapters.`);
  }

  if (opts.trim && !/^\d+(\.\d+)?x\d+(\.\d+)?$/.test(opts.trim)) return fail(`--trim "${opts.trim}" is not a size like 6x9.`);
  if (opts.theme && !FREE_THEMES.includes(opts.theme)) return fail(`--theme "${opts.theme}" is not a free theme. Free themes: ${FREE_THEMES.join(", ")}.`);
  const overrides: Partial<BookSettings> = {};
  if (opts.theme) overrides.theme = opts.theme;
  if (opts.trim) overrides.trim = opts.trim;
  if (opts.paper) overrides.paper = opts.paper;

  const fonts = await FontSet.load(async (f) => new Uint8Array(readFileSync(join(fontsDir, `${f}.ttf`))));
  const built = await buildBook(vault, manifest, fonts, overrides);
  const { book, layout } = built;
  log(`${book.meta.title}: ${layout.pages.length} pages at ${layout.trim.label}, built in ${built.ms} ms.`);
  for (const w of book.warnings) warn(w.message);
  for (const w of layout.warnings) {
    if (w.severity === "info") log(`  note: ${w.message}`);
    else warn(w.message);
  }

  mkdirSync(opts.out, { recursive: true });
  const files: string[] = [];
  const save = (name: string, data: Uint8Array): void => {
    const path = join(opts.out, name);
    writeFileSync(path, data);
    files.push(path);
    log(`  wrote ${path}`);
  };

  let errors = 0;
  if (opts.formats.includes("pdf")) {
    const blocked = pdfBlockers("free", built);
    if (blocked.length) {
      errors++;
      err(`${gh ? "::error::" : "Error: "}The print PDF can't be made in the free edition: ${blocked.map((b) => b.message).join(" ")}`);
    } else {
      const pdf = await exportPdf(built, fonts);
      save(pdf.name, pdf.data);
      if (opts.check) {
        const check = await checkKdpPdf(pdf.data, layout.trim, { bleed: book.settings.bleed, insideMarginPt: layout.margins.inside });
        for (const e of check.errors) {
          errors++;
          err(`${gh ? "::error::" : "Error: "}KDP check: ${e}`);
        }
        if (!check.errors.length) log(`  KDP check: the PDF passes (${check.pages} pages).`);
      }
    }
  }
  if (opts.formats.includes("epub")) {
    const blocked = ebookBlockers("free", built);
    if (blocked.length) {
      errors++;
      err(`${gh ? "::error::" : "Error: "}The EPUB can't be made in the free edition: ${blocked.map((b) => b.message).join(" ")}`);
    } else {
      const epub = await exportEpub(built, fonts, "free", { claim: false });
      save(epub.name, epub.data);
    }
  }
  const code = errors > 0 || (opts.strict && problems.length > 0) ? 1 : 0;
  log(code === 0 ? "Done." : opts.strict && !errors ? "Failed: --strict treats warnings as errors." : "Failed.");
  return { code, files };
}

export const ENTRY = async (): Promise<void> => {
  const fontsDir = fileURLToPath(new URL("./fonts/", import.meta.url));
  const res = await run(process.argv.slice(2), fontsDir, (l) => process.stdout.write(`${l}\n`), (l) => process.stderr.write(`${l}\n`));
  process.exitCode = res.code;
};
