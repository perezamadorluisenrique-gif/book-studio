/// <reference types="node" />
// The Word tab of the free edition: a Word copy of the whole book, also after the book gets another title.
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { serve } from "./serve";

let browser: Browser;
let base: string;
let stop: () => void;

beforeAll(async () => {
  const { server, url } = await serve("dist/web");
  base = url;
  stop = () => server.close();
  browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  stop?.();
});

it("makes a Word copy of the book, with its new title too", async () => {
  const page = await (await browser.newContext({ acceptDownloads: true, locale: "en-US" })).newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(base);
  await page.locator("input[type=file][aria-label='Choose your manuscript']").setInputFiles({ name: "The Keeper.md", mimeType: "text/markdown", buffer: Buffer.from("# One\n\nThe old keeper climbed the stairs.\n\n# Two\n\nA boat came at dawn.\n") });
  await page.locator(".bs-page.is-painted").first().waitFor({ state: "attached", timeout: 60_000 });
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible()) await skip.click();

  await page.locator("button", { hasText: "Book: details" }).click();
  await page.locator(".dt").getByLabel("Title", { exact: true }).fill("The Last Keeper");
  // The book is built again under its new name, instead of looking for the old one.
  await page.locator(".bs-status", { hasText: "The Last Keeper:" }).waitFor();

  await page.getByRole("tab", { name: "Word", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Make the Word copy" }).click()]);
  expect(download.suggestedFilename()).toBe("The Last Keeper.docx");
  const text = ((await (await JSZip.loadAsync(await readFile(await download.path()))).file("word/document.xml")?.async("string")) ?? "").replace(/<[^>]+>/g, " ");
  expect(text).toMatch(/One[\s\S]*The old keeper climbed the stairs\.[\s\S]*Two[\s\S]*A boat came at dawn\./);
  await page.context().close();
}, 90_000);
