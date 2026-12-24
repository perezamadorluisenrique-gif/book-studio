// The three questions the web app asks the shop about a Book Studio Pro key: is it good, may this browser use
// it, and where is the download. Only the key and a random id of this browser are sent, and only once somebody
// has entered a key. The contract is the shop's docs/api.md. No Pro code here: just the calls.

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type ShopProblem = "invalid" | "wrong-product" | "revoked" | "no-slot" | "busy" | "network" | "service" | "no-release";

export class ShopError extends Error {
  constructor(readonly problem: ShopProblem) {
    super(problem);
  }
}

/** How long a download may go without a byte. */
const STALLED = 20_000;

export const PRODUCT = "book-studio-pro";

/** Keys come from an email: any case, with stray spaces or line breaks, or with the words around them. */
export function cleanKey(raw: string): string {
  const text = raw.replace(/\s+/g, "").toUpperCase();
  return /BSPRO-[A-Z2-7]{24}(?![A-Z0-9])/.exec(text)?.[0] ?? text;
}

/** The key in a link `…/#key=BSPRO-…`, or null. What follows # never travels to a server. */
export function keyFromHash(hash: string): string | null {
  const raw = new URLSearchParams(hash.replace(/^#/, "")).get("key");
  return raw ? cleanKey(raw) : null;
}

export interface KeyState {
  valid: boolean;
  /** Whether this browser holds one of the key's devices. */
  active: boolean;
  latest: string;
}

export class Shop {
  constructor(
    private origin: string,
    private installId: string,
    private fetcher: Fetcher,
  ) {}

  private async post(path: string, key: string, bearer: boolean, wait = 30_000): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
    if (bearer) headers.Authorization = `Bearer ${key}`;
    let res: Response;
    try {
      res = await this.fetcher(`${this.origin}/api/v1/license/${path}`, {
        method: "POST",
        headers,
        body: bearer ? "{}" : JSON.stringify({ license_key: key, kind: "obsidian", install_id: this.installId }),
        signal: AbortSignal.timeout(wait),
      });
    } catch {
      throw new ShopError("network");
    }
    const body = (await res.json().catch(() => null)) as unknown;
    return { status: res.status, body: typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {} };
  }

  private fail(status: number): never {
    const known: Record<number, ShopProblem> = { 403: "revoked", 404: "invalid", 409: "no-slot", 422: "invalid", 429: "busy" };
    throw new ShopError(known[status] ?? "service");
  }

  async check(key: string): Promise<KeyState> {
    const { status, body } = await this.post("validate", key, false);
    if (status !== 200) this.fail(status);
    if (typeof body.valid !== "boolean") throw new ShopError("service");
    if (body.valid && body.plugin !== PRODUCT) throw new ShopError("wrong-product");
    return { valid: body.valid, active: body.activated === true, latest: typeof body.latest_version === "string" ? body.latest_version : "" };
  }

  /** Takes one of the key's devices for this browser. The key is checked first, so a key for another product never uses one up. True when this browser already had it. */
  async activate(key: string): Promise<boolean> {
    if (!/^[A-Z0-9]+-[A-Z2-7]{24}$/.test(key)) throw new ShopError("invalid");
    // `valid: false` is also the answer for a revoked key; activate tells the two apart.
    const { active } = await this.check(key);
    const { status, body } = await this.post("activate", key, false);
    if (status !== 200) this.fail(status);
    if (body.activated !== true) throw new ShopError("service");
    return active;
  }

  /** Gives the device back. False when the shop could not be reached; somebody is waiting to read why, so not for long. */
  async release(key: string): Promise<boolean> {
    try {
      const { status } = await this.post("deactivate", key, false, 10_000);
      return status === 200 || status === 404 || status === 403;
    } catch {
      return false;
    }
  }

  /** The newest version this key may download, and a link to it that lasts ten minutes. */
  async download(key: string): Promise<{ version: string; url: string }> {
    const { status, body } = await this.post("download", key, true);
    if (status === 404) throw new ShopError("no-release");
    if (status !== 200) this.fail(status);
    const { url, version } = body;
    if (typeof url !== "string" || typeof version !== "string" || !url.startsWith(`${this.origin}/`)) throw new ShopError("service");
    return { version, url };
  }

  /**
   * The zip's bytes. A transfer that stops half way is an error, never a short file. A train in a tunnel does not
   * close the connection, and Safari may not notice when one is cut: 20 seconds without a byte count as cut too.
   */
  async fetchZip(url: string, progress: (percent: number) => void = () => {}): Promise<Uint8Array> {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = <T>(step: Promise<T>): Promise<T> =>
      Promise.race([step, new Promise<never>((_, no) => (timer = setTimeout(() => no(new ShopError("network")), STALLED)))]).finally(() => clearTimeout(timer));
    try {
      const res = await alive(this.fetcher(url, { signal: stop.signal }));
      if (!res.ok) this.fail(res.status === 404 ? 500 : res.status);
      const total = Number(res.headers.get("Content-Length") ?? 0);
      const parts: Uint8Array[] = [];
      let size = 0;
      const reader = res.body!.getReader();
      for (;;) {
        const { done, value } = await alive(reader.read());
        if (done) break;
        parts.push(value);
        size += value.length;
        if (total) progress(Math.min(100, Math.floor((100 * size) / total)));
      }
      if (size < total) throw new ShopError("network");
      const all = new Uint8Array(size);
      let at = 0;
      for (const part of parts) {
        all.set(part, at);
        at += part.length;
      }
      return all;
    } catch (e) {
      stop.abort();
      throw e instanceof ShopError ? e : new ShopError("network");
    }
  }
}
