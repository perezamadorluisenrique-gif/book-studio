/// <reference types="node" />
// Beta readers, the whole way round: the author makes a copy, readers comment on a phone and on a computer, and the
// author sees each comment beside its sentence. READERS_BROWSER=webkit runs it on Safari's engine (CI does both).
import { AxeBuilder } from "@axe-core/playwright";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, devices, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readReaderFile, writeReaderFile } from "../../src/readers/comments";
import { serve } from "./serve";

const safari = process.env.READERS_BROWSER === "webkit";
const { defaultBrowserType: _, ...phone } = devices[safari ? "iPhone 13" : "Pixel 7"];
let browser: Browser;
let base: string;
let stop: () => void;
let dir: string;
let copy: string;
let html: string;
let author: Page;
const errors: string[] = [];

const watch = (page: Page): Page => {
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => errors.push(e.message));
  // One test cuts the connection on purpose: that message is the test's own doing.
  page.on("console", (m) => m.type() === "error" && !m.text().includes("ERR_INTERNET_DISCONNECTED") && errors.push(m.text()));
  return page;
};
const axe = async (page: Page, include?: string) => {
  let b = new AxeBuilder({ page });
  // The panel has the same heading levels as the rest of the studio.
  if (include) b = b.include(include).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
  return (await b.analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`);
};
/** Playwright has no share menu: this one keeps what it is given. */
const fakeShare = (ctx: BrowserContext) =>
  ctx.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; type: string; text: string } };
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: async (d: ShareData) => { const f = d.files![0]; w.shared = { name: f.name, type: f.type, text: await f.text() }; } });
  });

/** A finger on the first line of a sentence (the middle of a sentence that wraps may be on its neighbour). */
const touch = async (page: Page, sentence: string) => {
  const at = await page.locator("#book .s", { hasText: sentence }).first().evaluate(async (s) => {
    window.scrollBy({ top: s.getClientRects()[0].top - 160, behavior: "instant" });
    // Two frames, so the click lands on the page as it is after scrolling.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = s.getClientRects()[0];
    return { x: r.left + 4, y: r.top + r.height / 2 };
  });
  await page.mouse.click(at.x, at.y);
};
const say = async (page: Page, sentence: string, tag: string, text: string) => {
  await touch(page, sentence);
  await page.getByRole("button", { name: tag, exact: true }).click();
  await page.getByLabel("Your comment").last().fill(text);
  await page.getByRole("button", { name: "Save", exact: true }).click();
};
const addFile = (page: Page, path: string) => page.locator(".bs-rd-file").setInputFiles(path);

beforeAll(async () => {
  const { server, url } = await serve("dist/web");
  base = url;
  stop = () => server.close();
  browser = await (safari ? webkit.launch() : chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined }));
  dir = await mkdtemp(join(tmpdir(), "readers-"));

  author = watch(await (await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } })).newPage());
  await author.goto(`${base}?sample=oz`);
  await author.getByRole("tab", { name: "Readers" }).click({ timeout: 60_000 });
  await author.getByLabel("A note to your readers (optional)").fill("Thank you for <b>reading</b>.");
  await author.getByLabel("Questions for the end, one per line (optional)").fill("Who did you like most?\n");
  const [download] = await Promise.all([author.waitForEvent("download"), author.getByRole("button", { name: "Make the readers’ copy" }).click()]);
  copy = join(dir, download.suggestedFilename());
  await download.saveAs(copy);
  html = await readFile(copy, "utf8");
});
afterAll(async () => {
  await browser?.close();
  stop?.();
  if (process.env.READERS_KEEP) await cp(dir, process.env.READERS_KEEP, { recursive: true });
});

describe("beta readers", () => {
  it("makes one file with the book and a message that says how to open it", async () => {
    expect(copy).toMatch(/the-wonderful-wizard-of-oz-for-readers\.html$/);
    expect(html).toContain("Thank you for &lt;b&gt;reading&lt;/b&gt;.");
    // Nothing in the file loads from anywhere.
    expect(html.match(/(?:src|href)="(?!data:)[^"]*"/g)).toEqual([`href="${base}read/"`]);
    expect(await author.locator(".bs-rd-message").inputValue()).toContain(`open ${base}read/ in Safari`);
    expect(await axe(author, ".bs-panel-readers")).toEqual([]);
  });

  it("says what to do on a phone that will not run the file", async () => {
    const page = await (await browser.newContext({ ...phone, javaScriptEnabled: false })).newPage();
    await page.setContent(html);
    expect(await page.locator("#nojs").innerText()).toContain(`Open ${base}read/`);
    expect(await page.locator("#nojs").boundingBox().then((b) => b!.y)).toBeLessThan(10);
  });

  it("on a phone: opens the file, takes comments, keeps them and shares them", async () => {
    const ctx = await browser.newContext({ ...phone, locale: "en-US" });
    await fakeShare(ctx);
    const page = watch(await ctx.newPage());
    await page.goto(`${base}read/`);
    expect(await axe(page)).toEqual([]);
    await page.locator("#file").setInputFiles({ name: "holiday.html", mimeType: "text/html", buffer: Buffer.from("<p>hello") });
    await page.getByRole("alert").getByText("isn’t a readers’ copy").waitFor();
    await page.locator("#file").setInputFiles(copy);
    await page.getByRole("heading", { name: "The Wonderful Wizard of Oz" }).waitFor();
    await say(page, "Uncle Henry and Aunt Em had a big bed", "Slow", "Too many beds.");
    // Tapping another sentence keeps what was written about the first one.
    await touch(page, "There was no garret at all");
    await page.getByLabel("Your comment").last().fill("What is a garret?");
    await touch(page, "When Dorothy stood in the doorway");
    await page.getByLabel("Your comment").last().fill("Never mind.");
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(await page.locator(".s.has").count()).toBe(2);
    const made = page.getByRole("link", { name: "Made with Book Studio" });
    expect(await made.getAttribute("href")).toBe("https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=readers-copy");
    expect(await axe(page)).toEqual([]);
    // Nothing may be wider than the smallest phone: the whole page would slide sideways under the finger.
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.setViewportSize({ width, height });

    await page.reload();
    await page.locator(".s.has").first().waitFor();
    expect(await page.locator(".s.has").count()).toBe(2);
    // The sentence last read is on screen again.
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
    if (!safari) {
      // On the underground: no network, the book opens all the same.
      await page.evaluate(() => navigator.serviceWorker.ready);
      await ctx.setOffline(true);
      await page.reload();
      await page.locator(".s.has").first().waitFor();
      await ctx.setOffline(false);
    }

    await page.getByRole("button", { name: /Send comments/ }).first().click();
    await page.getByRole("button", { name: "Share the file" }).click();
    await page.getByText("Write your name first.").waitFor();
    await page.getByLabel(/Your name/).fill("Ana Ruiz");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: "Share the file" }).click();
    await page.getByText("Done. If you comment on more").waitFor();
    const file = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; text: string } }).shared);
    expect(file.name).toBe("the-wonderful-wizard-of-oz-comments-ana-ruiz.txt");
    expect(file.type).toBe("text/plain");
    expect(file.text).toContain("Slow: Too many beds.");
    await writeFile(join(dir, "ana.txt"), file.text);
    await ctx.close();
  });

  it("on a computer: the file opens by itself, with comments in the margin and the keyboard", async () => {
    const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 800 } });
    const page = watch(await ctx.newPage());
    await page.goto(pathToFileURL(copy).href);
    await say(page, "Dorothy lived in the midst", "Loved it", "What a start.");
    const card = page.locator(".card");
    const gap = await page.evaluate(() => Math.abs(document.querySelector(".card")!.getBoundingClientRect().top - document.querySelector(".s.has")!.getBoundingClientRect().top));
    expect(gap).toBeLessThan(6);
    // Arrow to the next sentence, Enter, write, Ctrl+Enter.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Their house again.");
    await page.keyboard.press("Control+Enter");
    expect(await card.count()).toBe(2);
    expect(await axe(page)).toEqual([]);
    await page.locator(".aa summary").click();
    await page.getByLabel("Dark page").check();
    expect(await axe(page)).toEqual([]);
    await page.getByLabel("Dark page").uncheck();
    await page.getByLabel("Who did you like most?").fill("Toto");
    await page.getByRole("button", { name: /Send comments/ }).first().click();
    await page.getByLabel(/Your name/).fill("Ben");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the file" }).click()]);
    await download.saveAs(join(dir, "ben.txt"));
    await ctx.close();
  });

  it("leaves the signature out when the author says so", async () => {
    await author.getByRole("tab", { name: "Readers" }).click();
    await author.getByLabel("End the copy with “Made with Book Studio”").uncheck();
    const [download] = await Promise.all([author.waitForEvent("download"), author.getByRole("button", { name: "Make the readers’ copy" }).click()]);
    const path = join(dir, "unsigned.html");
    await download.saveAs(path);
    const page = watch(await (await browser.newContext({ locale: "en-US" })).newPage());
    await page.goto(pathToFileURL(path).href);
    await page.getByRole("button", { name: /Send comments/ }).first().waitFor();
    expect(await page.getByText("Made with Book Studio").count()).toBe(0);
    await author.getByLabel("End the copy with “Made with Book Studio”").check();
    await page.context().close();
  });

  it("does not run anything a changed file carries", async () => {
    const page = await (await browser.newContext({ locale: "en-US" })).newPage();
    await page.goto(`${base}read/`);
    const bad = html.replace("<header class=\"front\">", `<header class="front" onclick="window.hacked=1"><img src="x" onerror="window.hacked=1"><img src="https://example.org/x.png"><a href="javascript:hacked=1">a</a><iframe srcdoc="x"></iframe><svg onload="window.hacked=1"></svg><style>*{display:none}</style>`);
    await page.locator("#file").setInputFiles({ name: "x.html", mimeType: "text/html", buffer: Buffer.from(bad) });
    await page.locator("#book h1").waitFor();
    expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
    expect(await page.locator("#book :is(a:not(.made a), iframe, svg, style, [onclick], [onerror], img[src^=http], img[src=x])").count()).toBe(0);
  });

  it("shows the author each comment beside its sentence, one reader at a time", async () => {
    await addFile(author, copy);
    await author.getByText("This is the copy for your readers").waitFor();
    await author.getByRole("button", { name: "OK", exact: true }).click();
    await addFile(author, join(dir, "ana.txt"));
    const said = author.locator(".bs-rd-passage", { hasText: "Too many beds." });
    await said.waitFor();
    // Both comments are on one paragraph: one passage, both sentences marked.
    expect(await author.locator(".bs-rd-passage").count()).toBe(1);
    expect(await said.locator("mark").allInnerTexts()).toEqual([expect.stringContaining("Uncle Henry and Aunt Em had a big bed"), expect.stringContaining("There was no garret")]);
    expect(await author.locator(".bs-rd-readers").innerText()).toMatch(/Ana Ruiz\s*2 comments · finished \d+ of 26 chapters/);
    await said.getByLabel("Done").first().check();
    await author.getByText("1 comment to go through").waitFor();
    expect(await axe(author, ".bs-panel-readers")).toEqual([]);

    // Rewritten after it was ticked: it is open again. Someone else on the same device is asked about, never swapped in.
    const sent = readReaderFile(await readFile(join(dir, "ana.txt"), "utf8"));
    if (!sent.ok) throw new Error("Ana's file cannot be read");
    const from = (name: string, text: string) => ({
      name: "x.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(writeReaderFile({ ...sent.file, reader: { ...sent.file.reader, name }, comments: sent.file.comments.map((c, i) => (i ? c : { ...c, text })) }, { heading: "", keep: "", tags: { love: "", confusing: "", slow: "", typo: "" } })),
    });
    await author.locator(".bs-rd-file").setInputFiles(from("Ana Ruiz", "Rewritten."));
    await author.getByText("2 comments to go through").waitFor();
    await author.locator(".bs-rd-file").setInputFiles(from("Bob", "Mine."));
    await author.getByText("comes from the same device as Ana Ruiz’s").waitFor();
    await author.getByRole("button", { name: "Cancel" }).click();
    expect(await author.getByText("Rewritten.").count()).toBe(1);
    await addFile(author, join(dir, "ana.txt"));

    // A second reader: keep the first, then change them.
    await addFile(author, join(dir, "ben.txt"));
    await author.getByRole("button", { name: "Keep Ana Ruiz" }).click();
    expect(await author.locator(".bs-rd-readers li").count()).toBe(1);
    await addFile(author, join(dir, "ben.txt"));
    await author.getByRole("button", { name: "Replace" }).click();
    await author.getByText("What a start.").waitFor();
    await author.getByText("Toto", { exact: true }).waitFor();
    expect(await author.getByText("Too many beds.").count()).toBe(0);

    // The same text pasted from a mail that quoted it.
    const quoted = (await readFile(join(dir, "ana.txt"), "utf8")).split("\n").map((l) => `> ${l}`).join("\r\n");
    await author.getByText("Or paste the text of their comments").click();
    await author.locator(".bs-rd-paste textarea").fill(quoted);
    await author.getByRole("button", { name: "Add the text" }).click();
    await author.getByRole("button", { name: "Replace" }).click();
    await author.getByText("Too many beds.").waitFor();
    expect(errors).toEqual([]);
  });
});

describe("beta readers and a new title", () => {
  const startBook = async (page: Page) => {
    await page.goto(`${base}?sample=oz`);
    await page.getByRole("button", { name: "Export print PDF" }).waitFor();
    await page.getByRole("button", { name: "My books" }).click();
    await page.getByLabel("Book name").fill("Night");
    await page.getByLabel("The Starter Book template").check();
    await page.getByRole("button", { name: "Create book" }).click();
    await page.locator("#ed-text").waitFor();
  };
  /** After a reload: open the only book again. */
  const reopen = async (page: Page) => {
    await page.getByRole("button", { name: "My books" }).click().catch(() => undefined);
    await page.locator(".proj-item").getByRole("button", { name: /^Open / }).first().click();
    await page.locator("#ed-text").waitFor();
  };
  const retitle = async (page: Page, title: string) => {
    await page.getByRole("button", { name: "Edit the book's details and cover" }).click();
    await page.locator(".dt").getByLabel("Title", { exact: true }).fill(title);
    await page.locator(".ed-status", { hasText: "Saved" }).waitFor({ state: "attached" });
    // A reload reads the book again, so nothing on screen is left over from the old title.
    await page.reload();
    await reopen(page);
  };
  /** One reader comments on the first chapter and the author adds the file. */
  const readOnce = async (page: Page) => {
    await page.getByRole("tab", { name: "Readers" }).click({ timeout: 60_000 });
    const [made] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Make the readers’ copy" }).click()]);
    const file = join(dir, "night.html");
    await made.saveAs(file);
    const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US" });
    const reader = watch(await ctx.newPage());
    await reader.goto(pathToFileURL(file).href);
    await touch(reader, (await reader.locator("#book .s").nth(3).innerText()).trim());
    await reader.getByRole("button", { name: "Loved it", exact: true }).click();
    await reader.getByLabel("Your comment").last().fill("Keep this line.");
    await reader.getByRole("button", { name: "Save", exact: true }).click();
    await reader.getByRole("button", { name: /Send comments/ }).first().click();
    await reader.getByLabel(/Your name/).fill("Cleo");
    const [sent] = await Promise.all([reader.waitForEvent("download"), reader.getByRole("button", { name: "Save the file" }).click()]);
    await sent.saveAs(join(dir, "cleo.txt"));
    await ctx.close();
    await addFile(page, join(dir, "cleo.txt"));
    await page.getByText("Keep this line.").waitFor();
  };
  const newAuthor = async () => watch(await (await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } })).newPage());

  it("keeps the comments and the preview choices when the title changes", async () => {
    const page = await newAuthor();
    await startBook(page);
    await page.getByRole("combobox", { name: "Trim size" }).selectOption("5x8", { timeout: 60_000 });
    await readOnce(page);
    await retitle(page, "A Longer Night");
    await page.getByRole("tab", { name: "Readers" }).click({ timeout: 60_000 });
    await page.getByText("Keep this line.").waitFor();
    expect(await page.getByRole("combobox", { name: "Trim size" }).inputValue()).toBe("5x8");
    await page.context().close();
  });

  it("brings back the comments of a title changed before this was fixed", async () => {
    const page = await newAuthor();
    await startBook(page);
    await page.getByRole("combobox", { name: "Trim size" }).selectOption("5x8", { timeout: 60_000 });
    await readOnce(page);
    // Put what was kept where earlier versions left it: under the name of the book's note.
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem("book-studio")!) as Record<string, unknown>;
      for (const key of Object.keys(data)) {
        const m = /^(settings|readers):(project:[^/]+)(\/.*)?$/.exec(key);
        if (!m) continue;
        data[`${m[1]}:${m[2]}/Old Name.md`] = data[key];
        delete data[key];
      }
      localStorage.setItem("book-studio", JSON.stringify(data));
    });
    await page.reload();
    await reopen(page);
    await page.getByRole("tab", { name: "Readers" }).click({ timeout: 60_000 });
    await page.getByText("Keep this line.").waitFor();
    expect(await page.getByRole("combobox", { name: "Trim size" }).inputValue()).toBe("5x8");
    await page.context().close();
  });
});
