/// <reference types="node" />
import type { Server } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "./serve";

// The same book open in two tabs: whoever saves last must not wipe what the other tab wrote.

let browser: Browser;
let server: Server;
let url: string;

beforeAll(async () => {
  ({ server, url } = await serve("dist/web"));
  browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined });
});
afterAll(async () => {
  await browser?.close();
  server?.close();
});

async function myBooks(page: Page): Promise<void> {
  await page.goto(url);
  await page.getByRole("button", { name: "My books", exact: true }).click();
  await page.locator("#proj-title").waitFor();
}

const chapter = (page: Page, title: string) => page.locator(".ws-list").getByRole("button", { name: title, exact: true });
const saved = (page: Page) => page.locator(".ws").getByText("Saved in this browser", { exact: true }).waitFor();

async function write(page: Page, title: string, text: string): Promise<void> {
  await chapter(page, title).click();
  await page.locator(".ws textarea").fill(text);
  await saved(page);
}

async function openTab(context: BrowserContext, name: string): Promise<Page> {
  const page = await context.newPage();
  await myBooks(page);
  await page.getByRole("button", { name: `Open ${name}` }).click();
  await page.locator(".ws textarea").waitFor();
  return page;
}

/** Everything the browser keeps: the book and its saved versions. */
const kept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ book: string; versions: string }>((ok, no) => {
        const r = indexedDB.open("book-studio");
        r.onerror = () => no(new Error("no database"));
        r.onsuccess = () => {
          const tx = r.result.transaction(["projects", "snapshots"]);
          const book = tx.objectStore("projects").getAll();
          const versions = tx.objectStore("snapshots").getAll();
          tx.oncomplete = () => {
            r.result.close();
            ok({ book: JSON.stringify(book.result), versions: JSON.stringify(versions.result) });
          };
        };
      }),
  );

async function withBook(): Promise<BrowserContext> {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await myBooks(page);
  await page.getByLabel("Book name").fill("Tides");
  await page.getByLabel("The Starter Book template").check();
  await page.getByRole("button", { name: "Create book" }).click();
  await page.locator(".ws textarea").waitFor();
  await page.close();
  return context;
}

describe("the same book in two tabs", () => {
  it("keeps what each tab wrote, and shows it in the other", async () => {
    const context = await withBook();
    const one = await openTab(context, "Tides");
    const two = await openTab(context, "Tides");
    await write(one, "Chapter One", "Written in the first tab.");
    await write(two, "Chapter Two", "Written in the second tab.");
    const { book } = await kept(two);
    expect(book).toContain("Written in the first tab.");
    expect(book).toContain("Written in the second tab.");
    await chapter(two, "Chapter One").click();
    expect(await two.locator(".ws textarea").inputValue()).toBe("Written in the first tab.");
    await context.close();
  });

  it("keeps both when the other tab could not hear (it was asleep, or it runs an older Book Studio)", async () => {
    const context = await withBook();
    const two = await context.newPage();
    // An older version, or a frozen tab: no news from the others.
    await two.addInitScript(() => Object.defineProperty(window, "BroadcastChannel", { value: undefined }));
    await myBooks(two);
    await two.getByRole("button", { name: "Open Tides" }).click();
    await two.locator(".ws textarea").waitFor();
    const one = await openTab(context, "Tides");
    await write(one, "Chapter One", "Written in the first tab.");
    await write(two, "Chapter Two", "Written in the second tab.");
    const { book, versions } = await kept(two);
    expect(book).toContain("Written in the second tab.");
    expect(book + versions).toContain("Written in the first tab.");
    await context.close();
  });

  it("renames, opens and copies the book as it is now, not as it was when the list was drawn", async () => {
    const context = await withBook();
    const list = await context.newPage();
    await myBooks(list);
    const one = await openTab(context, "Tides");
    await write(one, "Chapter One", "Written after the list was drawn.");
    await list.getByRole("button", { name: /^Rename/ }).click();
    const name = list.getByLabel("New name");
    await name.fill("High Tides");
    await name.press("Enter");
    await list.getByRole("button", { name: "Open High Tides" }).waitFor();
    expect((await kept(list)).book).toContain("Written after the list was drawn.");
    await context.close();
  });

  it("is saved the moment the page is put aside, as phones may close it there", async () => {
    const context = await withBook();
    const page = await openTab(context, "Tides");
    await page.evaluate(() => {
      const area = document.querySelector<HTMLTextAreaElement>(".ws textarea")!;
      area.value = "Typed and gone.";
      area.dispatchEvent(new Event("input", { bubbles: true }));
      // The half second that typing waits before it is saved never comes.
      window.setTimeout = (() => 0) as unknown as typeof window.setTimeout;
      Object.defineProperty(document, "hidden", { value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => (await kept(page)).book, { timeout: 400 }).toContain("Typed and gone.");
    await context.close();
  });
});
