/// <reference types="node" />
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "./serve";

// An author's path from the front page, and their books surviving a clean browser and a new address.
// Two servers on two ports are two origins, so the browser keeps their books apart, as with a new domain.

let browser: Browser;
let oldUrl: string;
let newUrl: string;
const servers: Server[] = [];
const DOCX = new URL("../fixtures/docx/word-like.docx", import.meta.url).pathname;

beforeAll(async () => {
  for (const set of [(u: string) => (oldUrl = u), (u: string) => (newUrl = u)]) {
    const { server, url } = await serve("dist/web");
    servers.push(server);
    set(url);
  }
  browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined });
});
afterAll(async () => {
  await browser?.close();
  for (const s of servers) s.close();
});

async function upload(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator("#land-drop").waitFor();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload your Word and see your book").click();
  await (await chooser).setFiles(DOCX);
}

async function myBooks(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: "My books", exact: true }).click();
  await page.locator("#proj-title").waitFor();
  return page.locator(".proj-name").allTextContents();
}

/** The names in the list, once it is drawn: on a slow machine the page has loaded before the books are read. */
async function listed(page: Page): Promise<string[]> {
  await page.locator(".proj-name").first().waitFor();
  return page.locator(".proj-name").allTextContents();
}

describe("from the front page to laid-out pages", () => {
  for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 780 }]] as const) {
    it(`uploads a Word file and shows its pages (${name})`, async () => {
      const context = await browser.newContext({ viewport, locale: "en-US" });
      const page = await context.newPage();
      await page.goto(oldUrl);
      await page.locator("#land-drop").waitFor();
      // A first visit is not asked about folders or Markdown.
      expect(await page.locator("#open-folder").isVisible()).toBe(false);
      expect(await page.locator(".app-header").textContent()).not.toContain("Markdown");
      expect(await page.locator("#land-title").evaluate((el) => el.getBoundingClientRect().top >= 0)).toBe(true);
      await upload(page, oldUrl);
      const pages = page.locator(".wiz-pages canvas");
      await pages.first().waitFor({ timeout: 60_000 });
      expect(await pages.count()).toBe(3);
      await pages.first().scrollIntoViewIfNeeded();
      expect(await pages.first().isVisible()).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await context.close();
    });
  }
});

describe("books are not lost", () => {
  async function withBook(): Promise<BrowserContext> {
    const context = await browser.newContext({ locale: "en-US", acceptDownloads: true });
    const page = await context.newPage();
    await upload(page, oldUrl);
    await page.locator(".wiz-pages canvas").first().waitFor({ timeout: 60_000 });
    await page.close();
    return context;
  }

  it("downloads all books and brings them back in a clean browser at another address", async () => {
    const context = await withBook();
    const page = await context.newPage();
    await page.goto(oldUrl);
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#proj-backup-all").click()]);
    const file = await readFile(await download.path());
    await context.close();

    const clean = await browser.newContext({ locale: "en-US" });
    const other = await clean.newPage();
    await other.goto(newUrl);
    await other.locator("#land-drop").waitFor();
    await other.locator("#proj-import-zip + input[type=file], #proj-import-zip + button + input[type=file]").setInputFiles({ name: "books.zip", mimeType: "application/zip", buffer: file });
    await other.getByText("Books added from the copy: 1.").waitFor();
    expect(await myBooks(other)).toEqual(["The Lighthouse"]);
    await other.getByRole("button", { name: "Open The Lighthouse" }).click();
    await other.locator(".bs-page, .bs-preview canvas").first().waitFor({ state: "attached", timeout: 60_000 });
    await clean.close();
  });

  it("moves them from the old address to the new one with one button", async () => {
    const context = await withBook();
    await context.route("**/move.json", (route) => {
      const atOld = route.request().url().startsWith(oldUrl);
      return route.fulfill({ json: atOld ? { to: newUrl } : { from: oldUrl } });
    });
    const page = await context.newPage();
    await page.goto(oldUrl);
    const popup = context.waitForEvent("page");
    await page.locator("#move-go").click();
    const moved = await popup;
    await page.getByText(/Books moved to .*: 1\./).waitFor({ timeout: 60_000 });
    expect(await listed(moved)).toEqual(["The Lighthouse"]);
    // The old address keeps its copy.
    await page.reload();
    expect(await listed(page)).toEqual(["The Lighthouse"]);
    await context.close();
  });
});
