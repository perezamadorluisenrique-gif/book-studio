import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { proPack } from "../scripts/pro-pack.mjs";
import { isNewer, PackError, readPack } from "../src/web/pro-pack";
import { cleanKey, keyFromHash, Shop, ShopError } from "../src/web/pro-shop";
import { DB_VERSION } from "../src/web/store";

const KEY = `BSPRO-${"ABCD2345".repeat(3)}`;

describe("the key", () => {
  it("is read as people paste it", () => {
    for (const typed of [KEY, KEY.toLowerCase(), `  ${KEY}\n`, `${KEY.slice(0, 14)} ${KEY.slice(14)}`, `Your key: ${KEY}.`]) expect(cleanKey(typed)).toBe(KEY);
  });
  it("is found in the link of the email", () => {
    expect(keyFromHash(`#key=${KEY}`)).toBe(KEY);
    expect(keyFromHash(`#key=${encodeURIComponent(KEY.toLowerCase())}`)).toBe(KEY);
    for (const hash of ["", "#", "#chapter", "#key="]) expect(keyFromHash(hash)).toBeNull();
  });
});

describe("the shop's answers", () => {
  const answer = (status: number, body: unknown) => new Shop("https://shop.test", "id", () => Promise.resolve(new Response(JSON.stringify(body), { status })));
  const problem = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof ShopError ? e.problem : String(e)));

  it("become one clear problem each", async () => {
    for (const [status, expected] of [[403, "revoked"], [409, "no-slot"], [404, "invalid"], [429, "busy"], [500, "service"]] as const) {
      let first = true;
      const shop = new Shop("https://shop.test", "id", () => {
        // activate asks validate first
        const res = first ? new Response(JSON.stringify({ valid: true, plugin: "book-studio-pro", activated: false, latest_version: "1.5.0" })) : new Response("{}", { status });
        first = false;
        return Promise.resolve(res);
      });
      expect(await problem(shop.activate(KEY)), String(status)).toBe(expected);
    }
    expect(await problem(new Shop("https://shop.test", "id", () => Promise.reject(new TypeError("offline"))).check(KEY))).toBe("network");
    // Half a key is refused without asking the shop.
    expect(await problem(new Shop("https://shop.test", "id", () => Promise.reject(new Error("asked"))).activate(KEY.slice(0, -1)))).toBe("invalid");
    expect(await problem(answer(200, { valid: true, plugin: "typography-pro", activated: false }).activate(KEY))).toBe("wrong-product");
  });
});

describe("the download", () => {
  const zip = (bytes: number[][], total: number, ends: boolean) =>
    new Shop("https://shop.test", "id", () =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              for (const b of bytes) c.enqueue(new Uint8Array(b));
              if (ends) c.close();
            },
          }),
          { headers: { "Content-Length": String(total) } },
        ),
      ),
    ).fetchZip("https://shop.test/zip", (p) => seen.push(p));
  let seen: number[] = [];

  it("says how far it is and returns every byte in order", async () => {
    seen = [];
    expect([...(await zip([[1, 2], [3], [4]], 4, true))]).toEqual([1, 2, 3, 4]);
    expect(seen).toEqual([50, 75, 100]);
  });

  it("that ends early or goes silent is a cut connection, not a short file nor an endless wait", async () => {
    await expect(zip([[1, 2]], 4, true)).rejects.toMatchObject({ problem: "network" });
    vi.useFakeTimers();
    try {
      const silent = zip([[1, 2]], 4, false);
      const refused = expect(silent).rejects.toMatchObject({ problem: "network" });
      await vi.advanceTimersByTimeAsync(20_001);
      await refused;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the Pro pack", () => {
  const root = mkdtempSync(join(tmpdir(), "bs-pack-"));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put("web/index.html", '<meta charset="utf-8" /><link href="app.css"><link href="studio.css"><script src="app.js"></script>');
  for (const f of ["app.js", "app.css", "studio.css", "layout-worker.js", "chunks/a-1.js", "fonts/x/X.ttf", "sw.js", "en/index.html", "sample/oz/a.md"]) put(`web/${f}`, f);
  put("src/web/store.ts", `export const DB_VERSION = ${DB_VERSION};`);

  const zipOf = async (change: (files: Map<string, Buffer | string>) => void = () => {}) => {
    const files = new Map<string, Buffer | string>(proPack(join(root, "web"), "1.5.0", root).map((f) => [f.name, f.data]));
    change(files);
    const zip = new JSZip();
    for (const [name, data] of files) zip.file(name, data);
    return zip.generateAsync({ type: "uint8array" });
  };
  const problem = async (bytes: Uint8Array | Promise<Uint8Array>, data?: number) => readPack(await bytes, data).then(() => "ok", (e: unknown) => (e instanceof PackError ? e.problem : String(e)));
  const info = (change: (i: Record<string, unknown>) => void) => (files: Map<string, Buffer | string>) => {
    const i = JSON.parse(String(files.get("web/pack.json"))) as Record<string, unknown>;
    change(i);
    files.set("web/pack.json", JSON.stringify(i));
  };

  it("holds the app, not the website around it, under its version's address", async () => {
    const pack = await readPack(await zipOf());
    expect(pack.version).toBe("1.5.0");
    expect([...pack.files.keys()].sort()).toEqual(["app.css", "app.js", "chunks/a-1.js", "fonts/x/X.ttf", "index.html", "layout-worker.js", "studio.css"]);
    const page = new TextDecoder().decode(pack.files.get("index.html"));
    expect(page).toContain('<meta name="bs-pack" content="1.5.0" />');
    expect(page.match(/pro\/1\.5\.0\/(app\.js|app\.css|studio\.css)/g)).toHaveLength(3);
  });

  it("is refused when it is damaged, incomplete, of another product, or without a web edition", async () => {
    expect(await problem(new Uint8Array([1, 2, 3]))).toBe("damaged");
    expect(await problem(zipOf((f) => f.set("web/app.js", "other")))).toBe("damaged");
    expect(await problem(zipOf((f) => f.delete("web/app.css")))).toBe("damaged");
    expect(await problem(zipOf(info((i) => (i.product = "other"))))).toBe("damaged");
    expect(await problem(zipOf(info((i) => (i.version = "../1"))))).toBe("damaged");
    expect(await problem(zipOf(info((i) => Object.assign(i.files as object, { "../sw.js": "x" }))))).toBe("damaged");
    expect(await problem(zipOf((f) => f.delete("web/pack.json")))).toBe("no-web");
  });

  it("is refused when it is older than the books saved in this browser", async () => {
    expect(await problem(zipOf(), DB_VERSION)).toBe("ok");
    expect(await problem(zipOf(), DB_VERSION + 1)).toBe("too-old");
  });

  it("holds the storage version of the books (docs/PRO-WEB.md, before changing it)", () => {
    // Pro and the free app open the same database. If one of them raises its version, the other can't open the
    // books any more, and a buyer goes back and forth between the two. Settle that first, then change this number.
    expect(DB_VERSION).toBe(3);
  });

  it("compares versions as numbers", () => {
    expect(isNewer("1.10.0", "1.9.9")).toBe(true);
    for (const [a, b] of [["1.5.0", "1.5.0"], ["1.4.9", "1.5.0"], ["", "1.0.0"], ["x", "1.0.0"]]) expect(isNewer(a, b)).toBe(false);
  });
});
