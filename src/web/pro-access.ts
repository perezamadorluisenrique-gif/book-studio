// Opening Book Studio Pro in the web app: the window where a key is entered, the link that brings one, and what
// happens each time the app opens (is the key still good, is there a newer version). Loaded only in a build that
// names a shop (BOOK_STUDIO_PRO_SHOP). The same file runs in the free app and in Pro: a page that comes from the
// Pro pack says so with <meta name="bs-pack" content="its version">.

import { append, clear, h } from "../app/dom";
import type { Store } from "../app/host";
import { t } from "../app/ui-i18n";
import { currentVersion, dropOthers, holdVersion, installPack, isNewer, PackError, readPack, removePack } from "./pro-pack";
import { cleanKey, PRODUCT, Shop, ShopError, type Fetcher } from "./pro-shop";
import { readLocal, writeLocal } from "./storage";

/** The key is confirmed, and a new version looked for, at most this often. */
const CHECK_EVERY = 7 * 86_400_000;

export interface ProHost {
  shop: string;
  /** The app's address, with a slash at the end. */
  base: string;
  /** The version of the Pro pack this page comes from; empty in the free app. */
  pack: string;
  store: Store;
  fetcher: Fetcher;
  /** Opens a window with this content. */
  show(title: string, body: HTMLElement): void;
  notify(message: string): void;
  openUrl(url: string): void;
  /** Saves what is being written; called before every reload. False when it could not be saved. */
  flush(): Promise<boolean>;
  /** A bar at the top with one button. */
  offer(text: string, button: string, run: () => void): void;
}

interface Saved {
  key: string;
  provider: "bolsterfy";
  validatedAt: string;
}

/** Why Pro closed, kept in the settings until the free app has said it. */
type Ended = "key" | "device" | "removed";

export class ProAccess {
  /** The window of an activation under way. */
  private working: HTMLElement | null = null;
  private checking: Promise<string> | null = null;

  constructor(private host: ProHost) {}

  private get saved(): Saved | null {
    const v = this.host.store.get<Partial<Saved>>("license");
    return typeof v === "object" && v !== null && typeof v.key === "string" && v.key ? (v as Saved) : null;
  }

  private save(key: string): void {
    this.host.store.set("license", { key, provider: "bolsterfy", validatedAt: new Date().toISOString() } satisfies Saved);
    this.host.store.set("proEnded", undefined);
  }

  /** This browser's random id, made once: the shop counts it as one device. */
  private get shop(): Shop {
    let id = this.host.store.get<string>("installId");
    if (!id) {
      id = crypto.randomUUID();
      this.host.store.set("installId", id);
    }
    return new Shop(this.host.shop, id, this.host.fetcher);
  }

  /** False when there is writing that could not be saved: then the page stays. */
  private async reload(): Promise<boolean> {
    if (!(await this.host.flush())) {
      this.host.notify(t("proweb.unsaved"));
      return false;
    }
    // Without ?edition=free, or the page would come back as the free app.
    const url = new URL(window.location.href);
    if (url.searchParams.has("edition")) {
      url.searchParams.delete("edition");
      window.location.replace(url.href);
    } else window.location.reload();
    return true;
  }

  /** Each time the app opens. `linkKey` is the key of a link from the purchase email. */
  async start(linkKey: string | null): Promise<void> {
    const { pack, base, store } = this.host;
    const saved = this.saved;
    if (pack) holdVersion(pack);
    void this.releaseOld();
    // The key is filled in and the person presses Activate: a link opened in the wrong browser must not use up a device.
    // The replacement for a key that ended: ask for it first, or the reload would lose it.
    if (linkKey && linkKey !== saved?.key) return this.open(linkKey);
    if (pack) {
      // Nothing has been written yet in this page, so this is the moment to close Pro if the shop said no last time.
      if (!saved || store.get("proEnded")) return this.backToFree();
      await dropOthers(base).catch(() => undefined);
      if (store.get("proSeen") !== pack) {
        store.set("proSeen", pack);
        this.host.notify(t("proweb.welcome", { version: pack }));
      }
    }
    if (linkKey) {
      if (pack) this.host.notify(t("proweb.already"));
      else this.open();
      return;
    }
    if (!saved) return;
    if (pack) return void (await this.check(false));
    // The key is here but the free app opened. The browser may have cleared the Pro files: bring them back.
    if (new URLSearchParams(window.location.search).get("edition") === "free") return;
    if (!(await currentVersion(base))) await this.restore(saved.key);
  }

  /** Closes Pro in this browser, unless another tab has changed the key `ended` for a good one. The books are not touched. */
  private async backToFree(ended?: string): Promise<void> {
    if (ended && this.saved && this.saved.key !== ended) return void (await this.reload());
    if (this.host.pack && !(await this.host.flush())) return this.host.notify(t("proweb.unsaved"));
    this.host.store.set("license", undefined);
    if ((await removePack(this.host.base)) && this.host.pack) await this.reload();
  }

  /** Gives back the device of a key that was changed for another, if the shop could not be told then. */
  private async releaseOld(): Promise<void> {
    const old = this.host.store.get<string>("proRelease");
    if (old && (old === this.saved?.key || (await this.shop.release(old)))) this.host.store.set("proRelease", undefined);
  }

  private async restore(key: string): Promise<void> {
    // It could not be saved here a short while ago: "Open Pro" in the window tries again.
    if (Date.now() - (this.host.store.get<number>("proTried") ?? 0) < CHECK_EVERY) return;
    try {
      const state = await this.shop.check(key);
      if (!state.valid || !state.active) {
        this.host.store.set("license", undefined);
        this.host.store.set("proEnded", (state.valid ? "device" : "key") satisfies Ended);
        return this.sayEnded();
      }
      await this.fetchPack(key);
      this.offerReload(t("proweb.back"));
    } catch (e) {
      if (e instanceof PackError) {
        this.host.store.set("proTried", Date.now());
        this.host.offer(this.explain(e), t("proweb.more"), () => this.open());
      }
      // No network, or the shop is down: the free app works, and the next visit tries again.
    }
  }

  private offerReload(text: string): void {
    this.host.offer(text, t("pwa.reload"), () => void this.reload());
  }

  /** Downloads, checks and saves the version this key may use, if it is newer than `than`. Returns the version saved. */
  private async fetchPack(key: string, than = "", step: (text: string) => void = () => {}): Promise<string | null> {
    const shop = this.shop;
    const { version, url } = await shop.download(key);
    if (than && !isNewer(version, than)) return null;
    // In tenths: a screen reader says every change.
    let shown = 0;
    const zip = await shop.fetchZip(url, (percent) => {
      const tenth = Math.floor(percent / 10) * 10;
      if (tenth > shown) step(`${t("proweb.downloading")} ${(shown = tenth)} %`);
    });
    const pack = await readPack(zip);
    if (than && !isNewer(pack.version, than)) return null;
    await installPack(pack, this.host.base);
    return pack.version;
  }

  /**
   * Confirms the key and looks for a newer version. Only a clear "no" from the shop (a revoked key, or this
   * device freed from My Licenses) goes back to the free app, when the person reloads or the next time it opens;
   * no answer changes nothing. Returns what to say when the person asked for it.
   */
  private check(asked: boolean): Promise<string> {
    const saved = this.saved;
    if (!saved) return Promise.resolve("");
    const age = Date.now() - Date.parse(saved.validatedAt);
    if (!asked && age >= 0 && age < CHECK_EVERY) return Promise.resolve("");
    this.checking ??= this.askShop(saved).finally(() => (this.checking = null));
    return this.checking;
  }

  private async askShop(saved: Saved): Promise<string> {
    try {
      const state = await this.shop.check(saved.key);
      // Another tab changed the key meanwhile: this answer is about the old one.
      if (this.saved?.key !== saved.key) return "";
      if (!state.valid || !state.active) {
        const why: Ended = state.valid ? "device" : "key";
        this.host.store.set("proEnded", why);
        this.host.offer(t(`proweb.ended.${why}`), t("pwa.reload"), () => void this.backToFree(saved.key));
        return t(`proweb.ended.${why}`);
      }
      const fresh = isNewer(state.latest, this.host.pack) ? await this.fetchPack(saved.key, this.host.pack) : null;
      if (this.saved?.key !== saved.key) return "";
      this.save(saved.key);
      if (!fresh) return t("proweb.latest", { version: this.host.pack });
      const text = t("proweb.newVersion", { version: fresh });
      this.offerReload(text);
      return text;
    } catch (e) {
      // The key is good but the new version can't be kept here: don't download it again on every visit.
      if (e instanceof PackError && this.saved?.key === saved.key) this.save(saved.key);
      return this.explain(e);
    }
  }

  private explain(e: unknown): string {
    if (e instanceof ShopError) {
      switch (e.problem) {
        case "invalid": return t("proweb.e.invalid");
        case "wrong-product": return t("proweb.e.wrongProduct");
        case "revoked": return t("proweb.e.revoked");
        case "no-slot": return t("proweb.e.noSlot");
        case "busy": return t("proweb.e.busy");
        case "network": return t("proweb.e.network");
        case "no-release": return t(this.host.pack ? "proweb.e.noUpdate" : "proweb.e.noWeb");
        case "service": return t("proweb.e.service");
      }
    }
    if (e instanceof PackError) {
      switch (e.problem) {
        case "damaged": return t("proweb.e.damaged");
        case "no-web": return t(this.host.pack ? "proweb.e.noUpdate" : "proweb.e.noWeb");
        case "too-old": return t("proweb.e.tooOld");
        case "storage": return t("proweb.e.storage");
      }
    }
    return t("proweb.e.service");
  }

  /** Why Pro can't be kept in this browser, or null. Asked before the shop, so a private window never uses up a device. */
  private async obstacle(): Promise<string | null> {
    const container = "serviceWorker" in navigator && window.isSecureContext && "caches" in window ? navigator.serviceWorker : null;
    if (!container) return t("proweb.e.noWorker");
    const readyIn = (ms: number) => Promise.race([container.ready.then(() => true), new Promise<boolean>((ok) => window.setTimeout(() => ok(false), ms))]);
    if (!(await readyIn(10_000))) {
      // Refused, or still saving the app on a slow connection?
      if (!(await container.getRegistration().catch(() => undefined))) return t("proweb.e.noWorker");
      if (!(await readyIn(60_000))) return t("proweb.e.slow");
    }
    writeLocal("bs-probe", "1");
    if (readLocal("bs-probe") !== "1") return t("proweb.e.noWorker");
    return null;
  }

  private async activate(key: string, step: (text: string) => void): Promise<void> {
    step(t("proweb.checking"));
    const before = this.saved?.key;
    const hadIt = await this.shop.activate(key);
    step(t("proweb.downloading"));
    try {
      await this.fetchPack(key, "", step);
    } catch (e) {
      // Pro did not open, so this browser must not keep a device it has just taken. Waited for: a second try must come after it.
      if (!hadIt) await this.shop.release(key);
      throw e;
    }
    this.save(key);
    this.host.store.set("proTried", undefined);
    if (before && before !== key) {
      this.host.store.set("proRelease", before);
      await this.releaseOld();
    }
    // Ask the browser not to clear this site on its own when space runs short.
    void navigator.storage?.persist?.().catch(() => false);
  }

  /** The Pro window: enter a key (`linkKey` is filled in), or see and remove the one that is here. */
  open(linkKey?: string): void {
    // Closed and opened again half way: the same window, still going.
    if (this.working) return this.host.show("Book Studio Pro", this.working);
    const box = h("div", { cls: "app-pro" });
    this.host.show("Book Studio Pro", box);
    const saved = this.saved;
    if (saved && !linkKey) this.drawActive(box, saved);
    else this.drawEntry(box, linkKey);
  }

  private drawEntry(box: HTMLElement, linkKey?: string): void {
    clear(box);
    const status = h("p", { cls: "app-pro-status", attr: { role: "status" } });
    const error = h("p", { cls: "app-pro-error", attr: { role: "alert", id: "pro-error" } });
    const input = h("input", { attr: { id: "pro-key", type: "text", "aria-describedby": "pro-error", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "BSPRO-…" } });
    const go = h("button", { cls: "mod-cta", text: t("lic.activate"), attr: { type: "button", id: "pro-activate" } });
    const licenses = this.licensesButton();
    licenses.hidden = true;
    const other = this.saved;
    const onScreen = () => box.closest("dialog")?.open === true;
    const failed = (text: string) => {
      go.disabled = input.disabled = false;
      status.textContent = "";
      error.textContent = text;
      if (onScreen()) input.focus();
      else this.host.offer(text, t("proweb.retry"), () => this.open(input.value));
    };
    const run = async () => {
      const key = cleanKey(input.value);
      if (this.working) return;
      this.working = box;
      go.disabled = input.disabled = true;
      input.removeAttribute("aria-invalid");
      error.textContent = "";
      licenses.hidden = true;
      try {
        if (!key) throw new ShopError("invalid");
        status.textContent = t("proweb.preparing");
        const obstacle = await this.obstacle();
        if (obstacle) return failed(obstacle);
        await this.activate(key, (text) => (status.textContent = text));
        status.textContent = t("proweb.opening");
        // Closed while it was downloading: they may be writing, so ask instead of reloading.
        if (onScreen()) {
          if (!(await this.reload())) failed(t("proweb.unsaved"));
        } else this.offerReload(t("proweb.ready"));
      } catch (e) {
        licenses.hidden = !((e instanceof ShopError && (e.problem === "no-slot" || e.problem === "revoked")) || (e instanceof PackError && e.problem === "too-old"));
        input.setAttribute("aria-invalid", String(e instanceof ShopError && (e.problem === "invalid" || e.problem === "wrong-product" || e.problem === "revoked")));
        failed(this.explain(e));
      } finally {
        this.working = null;
      }
    };
    go.addEventListener("click", () => void run());
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      // The window is a form: Enter must not close it.
      e.preventDefault();
      void run();
    });
    append(
      box,
      h("p", { text: other ? t("proweb.replace", { end: other.key.slice(-4) }) : t("proweb.intro") }),
      h("label", { attr: { for: "pro-key" }, text: t("proweb.keyLabel") }),
      h("div", { cls: "app-pro-row" }, input, go),
      status,
      error,
      h("div", { cls: "app-pro-row" }, licenses, h("button", { text: t("lic.getPro"), attr: { type: "button", id: "pro-get" }, on: { click: () => this.host.openUrl(`${this.host.shop}/plugins/${PRODUCT}?ref=web-app`) } })),
      h("p", { cls: "app-pro-note", text: t("proweb.privacy") }),
    );
    if (linkKey) {
      input.value = linkKey;
      go.focus();
    } else input.focus();
  }

  private drawActive(box: HTMLElement, saved: Saved): void {
    clear(box);
    const { pack } = this.host;
    const status = h("p", { cls: "app-pro-status", attr: { role: "status" } });
    const button = (text: string, id: string, run: (el: HTMLButtonElement) => Promise<void>) => {
      const el = h("button", { text, attr: { type: "button", id } });
      el.addEventListener("click", () => {
        el.disabled = true;
        void run(el).finally(() => (el.disabled = false));
      });
      return el;
    };
    let step: "ask" | "remove" | "insist" = "ask";
    append(
      box,
      h("p", { text: pack ? t("proweb.active", { version: pack, end: saved.key.slice(-4) }) : t("proweb.activeFree", { end: saved.key.slice(-4) }) }),
      status,
      h(
        "div",
        { cls: "app-pro-row" },
        pack
          ? button(t("proweb.checkNow"), "pro-check", async () => {
              status.textContent = t("proweb.checking");
              status.textContent = await this.check(true);
            })
          : button(t("proweb.openPro"), "pro-open", async () => {
              status.textContent = t("proweb.downloading");
              try {
                if (!(await currentVersion(this.host.base))) await this.fetchPack(saved.key, "", (text) => (status.textContent = text));
                if (!(await this.reload())) status.textContent = t("proweb.unsaved");
              } catch (e) {
                status.textContent = this.explain(e);
              }
            }),
        button(t("lic.remove"), "pro-remove", async (el) => {
          if (step === "ask") {
            step = "remove";
            status.textContent = t("proweb.removeAsk");
            el.textContent = t("proweb.removeYes");
            return;
          }
          if (step === "remove") {
            status.textContent = t("proweb.removing");
            if (!(await this.shop.release(saved.key))) {
              step = "insist";
              status.textContent = t("proweb.removeOffline");
              return;
            }
          }
          this.host.store.set("proEnded", "removed" satisfies Ended);
          await this.backToFree();
          if (pack) return;
          this.sayEnded();
          this.drawEntry(box);
        }),
        this.licensesButton(),
      ),
      h("p", { cls: "app-pro-note", text: t("proweb.privacy") }),
    );
  }

  private licensesButton(): HTMLButtonElement {
    return h("button", { text: t("proweb.myLicenses"), attr: { type: "button", id: "pro-licenses" }, on: { click: () => this.host.openUrl(`${this.host.shop}/my-licenses`) } });
  }

  /** Said once, in the free app, after Pro closed: the page was reloaded, so it could not be said before. */
  sayEnded(): void {
    const why = this.host.store.get<Ended>("proEnded");
    if (this.host.pack || !why) return;
    this.host.store.set("proEnded", undefined);
    if (why === "removed") this.host.notify(t("proweb.removed"));
    else this.host.offer(t(`proweb.ended.${why}`), t("proweb.details"), () => this.open());
  }
}
