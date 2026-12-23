/// <reference types="node" />
import { AxeBuilder } from "@axe-core/playwright";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { promisify } from "node:util";
import JSZip from "jszip";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { PRO_INCLUDED } from "../../src/edition";
import { proPack } from "../../scripts/pro-pack.mjs";
import { fakeShop, SHOP, type FakeShop } from "./shop";
import { serve } from "./serve";

// A Pro key opens Pro in the web app, against a stand-in shop. Here the "Pro" pack is this same free app packed
// as Pro (there is no Pro code in this repository); with the Pro overlay on top, it is the real one.
// The builds go to out/, so dist/web stays what the other tests and the website use.

const SITE = "out/e2e-pro/site";
const PACK = "out/e2e-pro/pack";
const KEY = `BSPRO-${"ABCD2345".repeat(3)}`;
const OTHER = `BSPRO-${"WXYZ6723".repeat(3)}`;

let browser: Browser;
let server: Server;
let base: string;
let shop: FakeShop;
let v1: Buffer;
let v2: Buffer;

async function zipOf(version: string, change: (files: { name: string; data: Buffer }[]) => void = () => {}): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("book-studio-pro/main.js", "// the Obsidian plugin");
  const files = proPack(PACK, version);
  change(files);
  for (const f of files) zip.file(f.name, f.data);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

beforeAll(async () => {
  const build = (out: string, env: Record<string, string>) =>
    promisify(execFile)("node", ["esbuild.config.mjs", "production", "web"], { env: { ...process.env, BOOK_STUDIO_WEB_OUT: out, BOOK_STUDIO_PRO_SHOP: SHOP, ...env } });
  await Promise.all([build(SITE, { BOOK_STUDIO_EDITION: "community" }), build(PACK, {})]);
  [v1, v2] = await Promise.all([zipOf("1.5.0"), zipOf("1.6.0")]);
  shop = await fakeShop();
  ({ server, url: base } = await serve(SITE));
  shop.origins = [new URL(base).origin];
  browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined, args: ["--no-proxy-server", `--host-resolver-rules=MAP shop.book-studio.test:443 127.0.0.1:${shop.port}`] });
}, 180_000);
afterAll(async () => {
  await browser?.close();
  server?.close();
  shop?.close();
});
beforeEach(() => {
  shop.keys = new Map([[KEY, { status: "active", plugin: "book-studio-pro", max: 3, devices: new Set(), version: "1.5.0" }]]);
  shop.zips = new Map([["1.5.0", v1]]);
  shop.calls = [];
  shop.sent = [];
  shop.cut = false;
});

const newContext = (o: Parameters<Browser["newContext"]>[0] = {}) => browser.newContext({ locale: "en-US", ignoreHTTPSErrors: true, ...o });
/** The Pro version a page runs, "" for the free app. */
const edition = (page: Page) => page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="bs-pack"]')?.content ?? "");
const becomes = (page: Page, version: string) => expect.poll(() => edition(page).catch(() => "loading"), { timeout: 60_000 }).toBe(version);
const setting = (page: Page, key: string) => page.evaluate((k) => (JSON.parse(localStorage.getItem("book-studio") ?? "{}") as Record<string, unknown>)[k], key);

async function enter(page: Page, key: string): Promise<void> {
  await page.locator("#open-pro").click();
  await page.locator("#pro-key").fill(key);
  await page.locator("#pro-activate").click();
}
async function writeBook(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "My books", exact: true }).click();
  await page.locator("#proj-title").waitFor();
  await page.getByLabel("Book name").fill(name);
  await page.getByLabel("The Starter Book template").check();
  await page.getByRole("button", { name: "Create book" }).click();
  await page.locator(".bs-page.is-painted").first().waitFor({ timeout: 60_000 });
}
const books = (page: Page) => page.locator(".proj-name").allTextContents();
/** Makes the weekly check due. */
const aWeekLater = (page: Page) =>
  page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("book-studio") ?? "{}") as { license: { validatedAt: string } };
    s.license.validatedAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
    localStorage.setItem("book-studio", JSON.stringify(s));
  });
async function openPro(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${base}#key=${KEY}`);
  await page.locator("#pro-activate").click();
  await becomes(page, "1.5.0");
  await page.locator("#open-pro").waitFor();
  return page;
}

describe("Pro switched off (what is published until the sale opens)", () => {
  it("has no key window, ignores #key= and names no shop", async () => {
    if (!existsSync("dist/web/app.js")) throw new Error("run npm run build:web first");
    const code = ["app.js", "sw.js", ...readdirSync("dist/web/chunks").map((f) => `chunks/${f}`)].map((f) => readFileSync(`dist/web/${f}`, "utf8")).join("\n");
    expect(code.includes("/api/v1/license")).toBe(false);
    expect(code.includes("const PRO = false;")).toBe(true);
    const { server: plain, url } = await serve("dist/web");
    const context = await newContext();
    const page = await context.newPage();
    await page.goto(`${url}#key=${KEY}`);
    await page.locator("#land-drop, #proj-title").first().waitFor();
    await page.waitForLoadState("networkidle");
    expect(await page.locator("#open-pro").count()).toBe(0);
    expect(new URL(page.url()).hash).toBe(`#key=${KEY}`);
    expect(shop.calls).toEqual([]);
    await context.close();
    plain.close();
  });
});

describe("a good key", () => {
  it("opens Pro at the same address with the same books, and works with no network", async () => {
    const context = await newContext({ acceptDownloads: true });
    const page = await context.newPage();
    await page.goto(base);
    await writeBook(page, "The Lighthouse");
    await page.goto(base);
    // Pasted from an email: lower case, with a line break in the middle.
    await enter(page, `  ${KEY.slice(0, 12).toLowerCase()} ${KEY.slice(12)} `);
    await becomes(page, "1.5.0");
    expect(page.url()).toBe(base);
    await page.getByText("Book Studio Pro 1.5.0 is on in this browser").waitFor();
    expect(await books(page)).toEqual(["The Lighthouse"]);
    expect(shop.calls).toEqual(["validate", "activate", "download", "download/7/1.5.0"]);
    expect(await page.locator(".app-title").textContent()).toBe("Book Studio Pro");
    if (PRO_INCLUDED) await page.getByRole("button", { name: "Catalog (Pro)" }).waitFor();

    // Every file of the app comes from the pack, never from the free app next to it.
    const own: string[] = [];
    page.on("request", (r) => /\.(js|css|ttf)$/.test(r.url()) && own.push(r.url().slice(base.length)));
    await context.setOffline(true);
    await page.goto(base);
    expect(await edition(page)).toBe("1.5.0");
    await page.getByRole("button", { name: "Open The Lighthouse" }).click();
    await page.locator(".bs-page.is-painted").first().waitFor({ timeout: 60_000 });
    if (PRO_INCLUDED) expect(await page.locator(".bs-badge.is-pro").first().textContent()).toBe("Pro");
    const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByRole("button", { name: "Export print PDF" }).click()]);
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
    expect(own.length).toBeGreaterThan(5);
    expect(own.filter((u) => !u.startsWith("pro/1.5.0/") && u !== "sw.js")).toEqual([]);
    expect(page.workers().map((w) => w.url())).toEqual([`${base}pro/1.5.0/layout-worker.js`]);
    await context.close();
  });

  it("comes in the link of the email, which leaves the address bar, and sends only the key and a random id", async () => {
    const context = await newContext();
    const page = await context.newPage();
    const asked: string[] = [];
    page.on("request", (r) => asked.push(r.url()));
    await page.goto(`${base}?sample=oz#key=${KEY.toLowerCase()}`);
    await page.waitForFunction(() => location.hash === "");
    // Filled in, not activated: a link opened in the wrong browser must not use up a device.
    expect(await page.locator("#pro-key").inputValue()).toBe(KEY);
    expect(shop.calls).toEqual([]);
    await page.locator("#pro-activate").click();
    expect(page.url()).toBe(`${base}?sample=oz`);
    await becomes(page, "1.5.0");
    expect(asked.some((u) => /BSPRO/i.test(u))).toBe(false);
    const id = [...shop.keys.get(KEY)!.devices][0];
    const allowed = JSON.stringify({ license_key: KEY, kind: "obsidian", install_id: id });
    expect(shop.sent.filter((s) => s !== "" && s !== "{}" && s !== allowed)).toEqual([]);

    // The same link again, in the open app, does nothing new.
    shop.calls = [];
    await page.evaluate((k) => (location.hash = `key=${k}`), KEY);
    await page.getByText("Book Studio Pro is already on in this browser.").waitFor();
    expect(shop.calls).toEqual([]);
    await context.close();
  });

  it("survives another tab that was open before and saves its settings", async () => {
    const context = await newContext();
    const first = await context.newPage();
    await first.goto(base);
    await first.locator("#open-pro").waitFor();
    const page = await openPro(context);
    await first.locator("#lang").selectOption("es");
    expect(await setting(page, "license")).toMatchObject({ key: KEY });
    await page.reload();
    await page.locator("#open-pro").waitFor();
    expect(await edition(page)).toBe("1.5.0");
    await context.close();
  });
});

describe("a key that can't open Pro says why and leaves the free app as it was", () => {
  async function refused(key: string, text: string, prepare: () => unknown = () => {}): Promise<{ page: Page; context: BrowserContext }> {
    await prepare();
    const context = await newContext();
    const page = await context.newPage();
    await page.goto(base);
    await enter(page, key);
    await page.locator(".app-pro-error", { hasText: text }).waitFor({ timeout: 30_000 });
    expect(await page.evaluate(() => caches.has("bs-pro"))).toBe(false);
    expect(await setting(page, "license")).toBeUndefined();
    await page.reload();
    await page.locator("#open-pro").waitFor();
    expect(await edition(page)).toBe("");
    return { page, context };
  }

  it("unknown, half copied, of another product, or revoked", async () => {
    for (const [key, text, prepare] of [
      [OTHER, "We don't recognize this key", () => {}],
      [KEY.slice(0, 20), "We don't recognize this key", () => {}],
      [KEY, "This key is for another product", () => (shop.keys.get(KEY)!.plugin = "typography-pro")],
      [KEY, "This key is no longer valid", () => Object.assign(shop.keys.get(KEY)!, { plugin: "book-studio-pro", status: "revoked" })],
    ] as const) {
      const { context } = await refused(key, text, prepare);
      expect(shop.keys.get(KEY)!.devices.size).toBe(0);
      await context.close();
    }
  });

  it("in use on all its devices, with the way to free one", async () => {
    shop.keys.get(KEY)!.devices = new Set(["a", "b", "c"]);
    const context = await newContext();
    const page = await context.newPage();
    await page.goto(base);
    await enter(page, KEY);
    await page.getByText("already in use on all its devices").waitFor();
    const opened = context.waitForEvent("page");
    await page.locator("#pro-licenses").click();
    await expect.poll(async () => (await opened).url()).toContain(`${SHOP}/my-licenses`);
    // Freed there, the same window works at the second try.
    shop.keys.get(KEY)!.devices.delete("a");
    await page.locator("#pro-activate").click();
    await becomes(page, "1.5.0");
    await context.close();
  });

  it("with a download cut half way, damaged, or from before the web edition; the device is given back", async () => {
    const cases: [string, () => unknown][] = [
      ["The connection was cut", () => (shop.cut = true)],
      ["The download arrived damaged", async () => ((shop.cut = false), shop.zips.set("1.5.0", await zipOf("1.5.0", (f) => (f.find((x) => x.name === "web/app.js")!.data = Buffer.from("alert(1)")))))],
      ["only works in Obsidian", async () => shop.zips.set("1.5.0", await new JSZip().file("book-studio-pro/main.js", "x").generateAsync({ type: "nodebuffer" }))],
    ];
    for (const [text, prepare] of cases) {
      const { context } = await refused(KEY, text, prepare);
      await expect.poll(() => shop.keys.get(KEY)!.devices.size).toBe(0);
      await context.close();
    }
  });

  it("with the window closed meanwhile, in a bar that brings the key back", async () => {
    shop.cut = true;
    const context = await newContext();
    const page = await context.newPage();
    await page.goto(base);
    let go = () => {};
    const held = new Promise<void>((ok) => (go = ok));
    await context.route(`${SHOP}/api/v1/license/download/**`, async (r) => (await held, r.continue()));
    await enter(page, KEY);
    await page.getByText("Downloading Book Studio Pro").waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#open-pro").click();
    await page.getByText("Downloading Book Studio Pro").waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    go();
    await page.locator("#pro-bar", { hasText: "The connection was cut" }).getByRole("button", { name: "Try again" }).click();
    expect(await page.locator("#pro-key").inputValue()).toBe(KEY);
    await context.close();
  });

  it("in a window with no service worker or no storage, without using the key", async () => {
    for (const script of [
      () => Object.defineProperty(Navigator.prototype, "serviceWorker", { get: () => ({ register: () => Promise.reject(new Error("private")), getRegistration: () => Promise.resolve(undefined), ready: new Promise(() => {}), addEventListener: () => {} }) }),
      () => void delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker,
      () => (Storage.prototype.setItem = () => { throw new Error("blocked"); }),
    ]) {
      const context = await newContext();
      await context.addInitScript(script);
      const page = await context.newPage();
      await page.goto(base);
      await enter(page, KEY);
      await page.getByText("This browser window can't keep Book Studio Pro").waitFor({ timeout: 30_000 });
      expect(shop.calls).toEqual([]);
      await context.close();
    }
  });
});

describe("Pro after it is open", () => {
  it("goes back to the free app with every book when the key is revoked, and not when the shop is silent", async () => {
    const context = await newContext();
    const page = await openPro(context);
    await writeBook(page, "Tides");
    // No answer: nothing changes.
    await aWeekLater(page);
    await context.route(`${SHOP}/**`, (r) => r.abort());
    await page.goto(base);
    await page.locator("#open-pro").waitFor();
    await page.waitForLoadState("networkidle");
    expect(await edition(page)).toBe("1.5.0");
    await context.unroute(`${SHOP}/**`);
    // Checked less than a week ago: the shop is not asked.
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("book-studio") ?? "{}") as { license: { validatedAt: string } };
      s.license.validatedAt = new Date().toISOString();
      localStorage.setItem("book-studio", JSON.stringify(s));
    });
    shop.calls = [];
    await page.goto(base);
    await page.locator("#open-pro").waitFor();
    await page.waitForLoadState("networkidle");
    expect(shop.calls).toEqual([]);

    shop.keys.get(KEY)!.status = "revoked";
    await aWeekLater(page);
    await page.goto(base);
    // Never under the person's hands: a bar says it, and the page stays as it is until they reload or come back.
    await page.locator("#pro-bar", { hasText: "This Pro key is no longer valid" }).waitFor();
    expect(await edition(page)).toBe("1.5.0");
    await page.goto(base);
    await becomes(page, "");
    await page.getByText("Your books are all here. If you asked for a new key").waitFor();
    expect(await books(page)).toEqual(["Tides"]);
    expect(await page.evaluate(() => caches.has("bs-pro"))).toBe(false);
    await context.close();
  });

  it("goes back when this device was freed from My Licenses, and the key turns it on again", async () => {
    const context = await newContext();
    const page = await openPro(context);
    shop.keys.get(KEY)!.devices.clear();
    await aWeekLater(page);
    await page.goto(base);
    await page.locator("#pro-bar", { hasText: "removed from your Pro devices" }).getByRole("button").click();
    await becomes(page, "");
    await page.getByRole("button", { name: "Enter a key" }).click();
    await page.locator("#pro-key").fill(KEY);
    await page.locator("#pro-activate").click();
    await becomes(page, "1.5.0");
    await page.goto(base);
    expect(await edition(page)).toBe("1.5.0");
    await context.close();
  });

  it("changes to another key from its link, and gives the old key its device back", async () => {
    shop.keys.set(OTHER, { status: "active", plugin: "book-studio-pro", max: 1, devices: new Set(), version: "1.5.0" });
    const context = await newContext();
    const page = await openPro(context);
    await page.evaluate((k) => (location.hash = `key=${k}`), OTHER);
    await page.getByText("This browser uses the key that ends in 2345").waitFor();
    await page.locator("#pro-activate").click();
    await expect.poll(() => setting(page, "license").catch(() => null), { timeout: 30_000 }).toMatchObject({ key: OTHER });
    await expect.poll(() => shop.keys.get(KEY)!.devices.size).toBe(0);
    expect(shop.keys.get(OTHER)!.devices.size).toBe(1);
    await context.close();
  });

  it("doesn't reload over writing that could not be saved", async () => {
    const context = await newContext();
    const page = await openPro(context);
    await writeBook(page, "Tides");
    await page.evaluate(() => (IDBObjectStore.prototype.put = () => { throw new Error("disk full"); }));
    await page.locator(".ws textarea").first().fill("Words that only live in this page.");
    await page.locator("#open-pro").click();
    await page.locator("#pro-remove").click();
    await page.locator("#pro-remove").click();
    await page.getByText("We couldn't save your last changes").waitFor();
    expect(await edition(page)).toBe("1.5.0");
    expect(await page.locator(".ws textarea").first().inputValue()).toBe("Words that only live in this page.");
    await context.close();
  });

  it("in an old tab, doesn't undo what another tab did: a new key, or a new version", async () => {
    shop.keys.set(OTHER, { status: "active", plugin: "book-studio-pro", max: 1, devices: new Set(), version: "1.6.0" });
    const context = await newContext();
    const old = await openPro(context);
    shop.keys.get(KEY)!.status = "revoked";
    await aWeekLater(old);
    await old.goto(base);
    await old.locator("#pro-bar", { hasText: "no longer valid" }).waitFor();
    // The link with the replacement key, in another tab, although Pro is about to close.
    shop.zips.set("1.6.0", v2);
    const page = await context.newPage();
    await page.goto(`${base}#key=${OTHER}`);
    await page.locator("#pro-activate").click();
    await becomes(page, "1.6.0");
    await page.locator("#open-pro").waitFor();
    await page.waitForLoadState("networkidle");
    // The old tab still has the files of its own version, and its bar no longer closes Pro.
    expect(await old.evaluate(async () => (await fetch("pro/1.5.0/layout-worker.js")).status)).toBe(200);
    await old.locator("#pro-bar").getByRole("button").click();
    await becomes(old, "1.6.0");
    expect(await setting(old, "license")).toMatchObject({ key: OTHER });
    expect(shop.keys.get(OTHER)!.devices.size).toBe(1);
    await context.close();
  });

  it("removes the key and frees the device; with the shop out of reach it says so and asks again", async () => {
    const context = await newContext();
    const page = await openPro(context);
    expect(shop.keys.get(KEY)!.devices.size).toBe(1);
    await page.locator("#open-pro").click();
    await context.route(`${SHOP}/**`, (r) => r.abort());
    await page.locator("#pro-remove").click();
    await page.getByText("Pro will close in this browser").waitFor();
    await page.getByRole("button", { name: "Yes, remove the key" }).click();
    await page.getByText("We couldn't reach the shop to free this device").waitFor();
    expect(await edition(page)).toBe("1.5.0");
    await context.unroute(`${SHOP}/**`);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#open-pro").click();
    await page.locator("#pro-remove").click();
    await page.locator("#pro-remove").click();
    await becomes(page, "");
    await page.getByText("The key was removed from this browser").waitFor();
    expect(shop.keys.get(KEY)!.devices.size).toBe(0);
    await page.locator("#open-pro").click();
    await page.locator("#pro-key").waitFor();
    await context.close();
  });

  it("moves from one version to the next whole, and keeps the old one when the new download fails", async () => {
    const context = await newContext();
    const page = await openPro(context);
    shop.zips.set("1.6.0", v2);
    shop.keys.get(KEY)!.version = "1.6.0";
    shop.cut = true;
    await page.locator("#open-pro").click();
    await page.locator("#pro-check").click();
    await page.getByText("The connection was cut").waitFor();
    await page.reload();
    await page.locator("#open-pro").waitFor();
    expect(await edition(page)).toBe("1.5.0");

    shop.cut = false;
    await aWeekLater(page);
    await page.goto(base);
    await page.getByText("Book Studio Pro 1.6.0 is ready.").waitFor({ timeout: 30_000 });
    // Until the person reloads, the open page keeps using its own version.
    expect(await edition(page)).toBe("1.5.0");
    expect(await page.evaluate(async () => (await fetch("pro/1.5.0/layout-worker.js")).status)).toBe(200);
    const loaded: string[] = [];
    page.on("request", (r) => /\.(js|css|ttf)$/.test(r.url()) && loaded.push(r.url().slice(base.length)));
    await page.getByRole("button", { name: "Reload now" }).click();
    await becomes(page, "1.6.0");
    await page.getByText("Book Studio Pro 1.6.0 is on").waitFor();
    expect(loaded.filter((u) => !u.startsWith("pro/1.6.0/") && u !== "sw.js")).toEqual([]);
    const left = await page.evaluate(async () => (await (await caches.open("bs-pro")).keys()).map((r) => r.url));
    expect(left.filter((u) => u.includes("/pro/1.5.0/"))).toEqual([]);
    await context.close();
  });

  it("stays on its version when the year of updates has ended", async () => {
    const context = await newContext();
    const page = await openPro(context);
    shop.zips.set("1.6.0", v2); // out, but this key may only download 1.5.0
    await page.locator("#open-pro").click();
    await page.locator("#pro-check").click();
    await page.getByText("You have the latest version your key includes (1.5.0).").waitFor();
    expect(shop.calls.filter((c) => c.startsWith("download/"))).toHaveLength(1);
    await context.close();
  });

  it("comes back by itself when the browser cleared its files, and ?edition=free always opens the free app", async () => {
    const context = await newContext();
    const page = await openPro(context);
    await page.goto(`${base}?edition=free`);
    await page.locator("#open-pro").click();
    expect(await edition(page)).toBe("");
    await page.locator("#pro-open").click();
    await becomes(page, "1.5.0");
    await page.evaluate(() => caches.delete("bs-pro"));
    await page.goto(base);
    await page.getByText("Your Book Studio Pro is ready again.").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Reload now" }).click();
    await becomes(page, "1.5.0");
    expect(shop.keys.get(KEY)!.devices.size).toBe(1);
    await context.close();
  });

  it("is kept when the website publishes a new free version", async () => {
    const context = await newContext();
    const page = await openPro(context);
    const sw = readFileSync(`${SITE}/sw.js`, "utf8");
    onTestFinished(() => writeFileSync(`${SITE}/sw.js`, sw));
    writeFileSync(`${SITE}/sw.js`, sw.replace(/const BUILD = "\w+"/, 'const BUILD = "feedfeedfeed"'));
    await page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())?.update()));
    await expect.poll(() => page.evaluate(() => caches.keys()), { timeout: 30_000 }).toEqual(expect.arrayContaining(["bs-core-feedfeedfeed", "bs-pro"]));
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("bs-core-")).length), { timeout: 30_000 }).toBe(1);
    expect(await page.locator("#update-bar").count()).toBe(0);
    await page.goto(base);
    expect(await edition(page)).toBe("1.5.0");
    await context.close();
  });
});

describe("the Pro window", () => {
  for (const [label, viewport, locale, colorScheme] of [["desktop", { width: 1280, height: 800 }, "en-US", "light"], ["phone, Spanish, dark", { width: 390, height: 844 }, "es-ES", "dark"]] as const) {
    it(`has no serious accessibility violations and fits, ${label}`, async () => {
      const context = await newContext({ viewport, locale, colorScheme, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await page.goto(base);
      await enter(page, OTHER);
      await page.locator(".app-pro-error", { hasText: /recogni[zs]e|reconocemos/ }).waitFor();
      const audit = async (shot: string) => {
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
        expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${shot}-${viewport.width}.png` });
      };
      await audit("pro-key-error");
      await page.locator("#pro-key").fill(KEY);
      await page.locator("#pro-key").press("Enter");
      await becomes(page, "1.5.0");
      if (process.env.E2E_SHOTS) {
        await page.locator(".app-toast").first().waitFor();
        await page.screenshot({ path: `${process.env.E2E_SHOTS}/pro-home-${viewport.width}.png` });
      }
      await page.locator("#open-pro").click();
      await audit("pro-active");
      await context.close();
    });
  }
});
