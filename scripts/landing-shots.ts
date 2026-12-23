/// <reference types="node" />
// Makes the pictures on the landing pages (site/img/landing-*.webp) from the real engine and the real app:
//
//   - A real .docx page and the book pages Book Studio makes from it (needs `soffice`).
//   - Screenshots of the app for the three steps (needs `npm run build:web` first).
//
// `npm run landing-shots` writes everything; `-- --pages` or `-- --app` does only that part.
// Needs `pdftoppm` (poppler) and a Chromium (E2E_CHROMIUM, or Playwright's own).

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { buildBook, exportPdf } from "../src/app/pipeline";
import { FontSet } from "../src/engine/fonts";
import { splitFrontmatter } from "../src/engine/markdown";
import { importFile } from "../src/project/import-file";
import { projectFromImport } from "../src/project/import-text";
import { projectToVault } from "../src/project/to-vault";
import { parseXml } from "../tests/docx-helper";
import { serve } from "../tests/e2e/serve";

const OUT = "site/img";
const say = (line: string): void => void process.stdout.write(`${line}\n`);
const args = process.argv.slice(2);
const only = args.includes("--pages") ? "pages" : args.includes("--app") ? "app" : "all";

const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined });

/** PNG bytes to WebP bytes, through the browser's own encoder. */
async function toWebp(png: Buffer, quality = 0.82): Promise<Buffer> {
  const page = await browser.newPage();
  const b64 = await page.evaluate(
    async ([data, q]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      return c.toDataURL("image/webp", q).split(",")[1];
    },
    [png.toString("base64"), quality] as const,
  );
  await page.close();
  return Buffer.from(b64, "base64");
}

function save(name: string, data: Buffer): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), data);
  say(`  ${join(OUT, name)} (${(data.length / 1024).toFixed(1)} KB)`);
}

// ── Before and after ──

// A real Word file and the pages Book Studio makes of it. The manuscript is written here the way most authors
// hand one over (Letter paper, Times, 1.5 line spacing), saved as .docx by LibreOffice (`soffice`), and then
// read by the same importer the app uses. The left picture is page 1 of that .docx; the right one is the first
// two pages of its first chapter in the finished book.

function manuscriptHtml(dir: string, files: string[]): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const chapters = files.map((f) => {
    const { body } = splitFrontmatter(readFileSync(join(dir, f), "utf8"));
    const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter((b) => b && !b.startsWith("!["));
    const title = blocks[0].startsWith("#") ? blocks.shift()!.replace(/^#+\s*/, "") : f.replace(/^.*\/\d+ |\.md$/g, "");
    const paragraphs = blocks.filter((b) => !b.startsWith("#")).map((b) => `<p>${esc(b.replace(/[*_]/g, "").replace(/\n/g, " "))}</p>`);
    return `<h1>${esc(title)}</h1>\n${paragraphs.join("\n")}`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: 8.5in 11in; margin: 1in }
body { font-family: "Liberation Serif", "Times New Roman", serif; font-size: 12pt }
h1 { font-size: 16pt; text-align: center }
p { line-height: 150%; text-indent: 0.4in; margin: 0 0 6pt 0; text-align: left }
</style></head><body>${chapters.join("\n")}</body></html>`;
}

async function pages(): Promise<void> {
  const fonts = await FontSet.load(async (f) => new Uint8Array(readFileSync(new URL(`../fonts/${f}.ttf`, import.meta.url))));
  const work = mkdtempSync(join(tmpdir(), "bs-shots-"));
  const soffice = (...a: string[]) => execFileSync("soffice", ["--headless", ...a, "--outdir", work], { stdio: "ignore" });
  const books = [
    { lang: "es", dir: "sample/leyendas", name: "Leyendas", files: ["Leyendas/02 Los ojos verdes.md", "Leyendas/03 El rayo de luna.md"] },
    { lang: "en", dir: "sample/oz", name: "The Wizard of Oz", files: ["Chapters/01 The Cyclone.md", "Chapters/02 The Council with the Munchkins.md"] },
  ] as const;
  for (const { lang, dir, name, files } of books) {
    const base = `manuscript-${lang}`;
    writeFileSync(join(work, `${base}.html`), manuscriptHtml(dir, [...files]));
    soffice("--infilter=HTML (StarWriter)", "--convert-to", "docx:MS Word 2007 XML", join(work, `${base}.html`));
    soffice("--convert-to", "pdf", join(work, `${base}.docx`));
    execFileSync("pdftoppm", ["-png", "-r", "72", "-f", "1", "-l", "1", "-singlefile", join(work, `${base}.pdf`), join(work, `${lang}-word`)]);
    save(`landing-${lang}-word.webp`, await toWebp(readFileSync(join(work, `${lang}-word.png`)), 0.8));

    const imported = await importFile(new Uint8Array(readFileSync(join(work, `${base}.docx`))), parseXml, `${base}.docx`);
    const project = projectFromImport(imported, { name, id: "p1", language: lang, now: 0 });
    const book = projectToVault(project);
    const built = await buildBook(book, book.bookPath, fonts);
    // The first page of the first chapter.
    const opener = built.layout.pages.findIndex((p) => p.role === "opener");
    if (opener < 0) throw new Error(`${lang}: the first chapter was not found`);
    const pdf = join(work, `${lang}-book.pdf`);
    writeFileSync(pdf, (await exportPdf(built, fonts)).data);
    const spread: string[] = [];
    for (const n of [opener + 1, opener + 2]) {
      execFileSync("pdftoppm", ["-png", "-r", "100", "-f", String(n), "-l", String(n), "-singlefile", pdf, join(work, `${lang}-p${n}`)]);
      spread.push(readFileSync(join(work, `${lang}-p${n}.png`)).toString("base64"));
    }
    save(`landing-${lang}-studio.webp`, await toWebp(await sideBySide(spread), 0.8));
  }
}

/** Two page pictures next to each other, as an open book. */
async function sideBySide(pngs: string[]): Promise<Buffer> {
  const page = await browser.newPage();
  const out = await page.evaluate(async (data) => {
    const imgs = await Promise.all(data.map(async (d) => {
      const img = new Image();
      img.src = `data:image/png;base64,${d}`;
      await img.decode();
      return img;
    }));
    const c = document.createElement("canvas");
    c.width = imgs[0].naturalWidth * 2;
    c.height = imgs[0].naturalHeight;
    const g = c.getContext("2d")!;
    imgs.forEach((img, i) => g.drawImage(img, i * imgs[0].naturalWidth, 0));
    g.fillStyle = "#c9c7c0";
    g.fillRect(imgs[0].naturalWidth - 1, 0, 2, c.height);
    return c.toDataURL("image/png").split(",")[1];
  }, pngs);
  await page.close();
  return Buffer.from(out, "base64");
}

// ── The app ──

async function shoot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> {
  await page.evaluate(() => document.getElementById("toasts")?.replaceChildren());
  save(name, await toWebp(await page.screenshot({ type: "png", clip }), 0.8));
}

async function app(): Promise<void> {
  const { server, url } = await serve("dist/web");
  try {
    for (const [lang, locale] of [["es", "es-ES"], ["en", "en-US"]] as const) {
      const context = await browser.newContext({ locale, viewport: { width: 1100, height: 720 }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      // 1. The first screen: nothing saved yet, drop a Word file here.
      await page.goto(url);
      await page.locator(".land-drop").waitFor();
      await shoot(page, `landing-${lang}-step1.webp`);
      // 2 and 3. A Word file dropped in, then the guide's style step and its download step.
      const docx = readFileSync(new URL(`../tests/fixtures/docx/${lang === "es" ? "spanish-patterns" : "word-like"}.docx`, import.meta.url));
      await page.locator("#land-drop").evaluate(async (el, bytes) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], "manuscript.docx"));
        el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, [...docx]);
      // The report of what the import left out may open a window on some files; close it.
      await page.locator(".wiz-title").waitFor({ timeout: 60_000 });
      await page.locator("#wiz-next").click();
      await page.locator(".wiz-thumb canvas").nth(4).waitFor({ timeout: 30_000 });
      await page.locator(".bs-page.is-painted").first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await shoot(page, `landing-${lang}-step2.webp`);
      await page.locator("#wiz-next").click();
      await page.locator("#wiz-next").click();
      await page.locator("#wiz-next").click();
      await page.locator(".wiz-downloads").waitFor();
      await shoot(page, `landing-${lang}-step3.webp`);
      await context.close();
    }
  } finally {
    server.close();
  }
}

try {
  if (only !== "app") await pages();
  if (only !== "pages") await app();
} finally {
  await browser.close();
}
