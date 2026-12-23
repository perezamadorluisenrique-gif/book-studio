// The Pro edition of the web app, kept in this browser. The shop's zip has a `web/` folder made by
// scripts/pro-pack.mjs: the whole app (code, styles, fonts) and pack.json with the hash of every file. It is
// saved in the cache "bs-pro" under `pro/<version>/…`, and `pro/current.json`, written last, says which version
// opens. The service worker (sw.js) serves both. So:
// - a download that fails or is cut never changes what opens;
// - every file of a version has its own address, so two versions, or Pro and the free app, never mix.

import JSZip from "jszip";
import { PRODUCT } from "./pro-shop";
import { DB_VERSION } from "./store";

/** Also in sw.js. */
export const PRO_CACHE = "bs-pro";
const CURRENT = "pro/current.json";

export type PackProblem = "damaged" | "no-web" | "too-old" | "storage";

export class PackError extends Error {
  constructor(readonly problem: PackProblem) {
    super(problem);
  }
}

export interface Pack {
  version: string;
  files: Map<string, Uint8Array>;
}

const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", json: "application/json", ttf: "font/ttf", txt: "text/plain; charset=utf-8" };
const SAFE_PATH = /^[\w@+-][\w.@+-]*(\/[\w@+-][\w.@+-]*)*$/;
const VERSION = /^\d+\.\d+\.\d+$/;

async function sha256(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True when version a is newer than b. */
export function isNewer(a: string, b: string): boolean {
  if (!VERSION.test(a) || !VERSION.test(b)) return false;
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && x[at] > y[at];
}

/** Reads the `web/` folder of the shop's zip and checks every file. Throws before anything is saved. */
export async function readPack(zipBytes: Uint8Array, dataVersion: number = DB_VERSION): Promise<Pack> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBytes);
  } catch {
    throw new PackError("damaged");
  }
  const list = zip.file("web/pack.json");
  if (!list) throw new PackError("no-web");
  let info: { format?: unknown; product?: unknown; version?: unknown; data?: unknown; files?: Record<string, unknown> };
  try {
    info = JSON.parse(await list.async("string")) as typeof info;
  } catch {
    throw new PackError("damaged");
  }
  const { version, files } = info;
  if (info.format !== 1 || info.product !== PRODUCT || typeof version !== "string" || !VERSION.test(version) || typeof files !== "object" || files === null) throw new PackError("damaged");
  // An older app can't open books that a newer one has already saved in this browser.
  if (typeof info.data !== "number" || info.data < dataVersion) throw new PackError("too-old");
  const out = new Map<string, Uint8Array>();
  for (const [path, hash] of Object.entries(files)) {
    const entry = SAFE_PATH.test(path) ? zip.file(`web/${path}`) : null;
    let data: Uint8Array;
    try {
      if (!entry) throw new Error(path);
      data = await entry.async("uint8array");
    } catch {
      throw new PackError("damaged");
    }
    if ((await sha256(data)) !== hash) throw new PackError("damaged");
    out.set(path, data);
  }
  if (!out.has("index.html") || !out.has("app.js")) throw new PackError("damaged");
  return { version, files: out };
}

/** The version that opens in this browser, or null when it is the free app. */
export async function currentVersion(base: string): Promise<string | null> {
  try {
    if (!(await caches.has(PRO_CACHE))) return null;
    const hit = await (await caches.open(PRO_CACHE)).match(new URL(CURRENT, base).href);
    return hit ? ((await hit.json()) as { version: string }).version : null;
  } catch {
    return null;
  }
}

const lockOf = (version: string) => `${PRO_CACHE}-${version}`;

/** Says, to every tab, that this page runs a version: its files stay until the page is gone. */
export function holdVersion(version: string): void {
  void navigator.locks?.request(lockOf(version), { mode: "shared" }, () => new Promise(() => undefined));
}

/** Saves a checked pack and, once every file is in, makes it the one that opens. */
export async function installPack(pack: Pack, base: string): Promise<void> {
  const save = async () => {
    const cache = await caches.open(PRO_CACHE);
    for (const [path, data] of pack.files) {
      const type = TYPES[path.split(".").pop() ?? ""] ?? "application/octet-stream";
      await cache.put(new URL(`pro/${pack.version}/${path}`, base).href, new Response(data as BodyInit, { headers: { "Content-Type": type } }));
    }
    // Only a whole version may become the one that opens.
    const saved = new Set((await cache.keys()).map((r) => r.url));
    for (const path of pack.files.keys()) if (!saved.has(new URL(`pro/${pack.version}/${path}`, base).href)) throw new Error(path);
    await cache.put(new URL(CURRENT, base).href, new Response(JSON.stringify({ version: pack.version }), { headers: { "Content-Type": "application/json" } }));
  };
  try {
    // Locked, so another tab that tidies up leaves these files alone.
    if (navigator.locks) await navigator.locks.request(lockOf(pack.version), { mode: "shared" }, save);
    else await save();
  } catch {
    await dropOthers(base).catch(() => undefined);
    throw new PackError("storage");
  }
}

/** Deletes every saved file that is not of the version that opens (an old version, or one that was cut short), except those a tab is using. */
export async function dropOthers(base: string): Promise<void> {
  const version = await currentVersion(base);
  const inUse = ((await navigator.locks?.query())?.held ?? []).flatMap((l) => (l.name?.startsWith(lockOf("")) ? [l.name.slice(lockOf("").length)] : []));
  const keep = [...(version ? [version] : []), ...inUse].map((v) => new URL(`pro/${v}/`, base).href);
  if (!keep.length) return void (await caches.delete(PRO_CACHE));
  const cache = await caches.open(PRO_CACHE);
  for (const req of await cache.keys()) if (req.url !== new URL(CURRENT, base).href && !keep.some((k) => req.url.startsWith(k))) await cache.delete(req);
}

/** Back to the free app. True when nothing of Pro is left, so the page can be reloaded without going round in circles. */
export async function removePack(base: string): Promise<boolean> {
  try {
    await caches.delete(PRO_CACHE);
  } catch {
    return false;
  }
  return (await currentVersion(base)) === null;
}
