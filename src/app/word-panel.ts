// The Word tab: a Word copy of the whole book for an editor who works there, with the notes a chapter embeds in their
// place. Making it is free; bringing the corrections back into the notes is Pro (word-return.ts).

import { hasFeature, type Plan } from "../engine/entitlements";
import { append, clear, h } from "./dom";
import type { StudioHost } from "./host";
import { claimTip, drawTip, tipOnScreen } from "./pro-tip";
import { t } from "./ui-i18n";
import { WordReturn } from "./word-return";

export interface WordPanelContext {
  host: StudioHost;
  /** The open book, or null before one is built. */
  book(): { path: string; title: string; key: string } | null;
  plan(): Plan;
  write(message: string, make: () => Promise<{ name: string; mime: string; data: Uint8Array }>): Promise<void>;
  refresh(): Promise<void>;
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class WordPanel {
  private back = new WordReturn();
  private active = false;
  private stale = true;
  private held: HTMLElement | null = null;

  constructor(
    private panel: HTMLElement,
    private ctx: WordPanelContext,
  ) {}

  /** The book was rebuilt, or another one was chosen. */
  render(): void {
    this.stale = true;
    if (this.active) this.draw();
  }

  show(active: boolean): void {
    this.active = active;
    if (active && this.stale) this.draw();
  }

  private draw(): void {
    const { host } = this.ctx;
    const book = this.ctx.book();
    const source = host.source();
    // The review goes back in as it was: so does the keyboard, which leaves with it.
    const focused = this.panel.ownerDocument.activeElement;
    if (focused && this.panel.contains(focused)) this.held = focused as HTMLElement;
    else if (focused !== this.panel.ownerDocument.body) this.held = null;
    clear(this.panel);
    if (!book || !source) return;
    this.stale = false;
    const tip = h("div");
    const make = h("button", {
      cls: "mod-cta",
      text: t("wd.make"),
      on: {
        click: () =>
          void this.ctx
            .write(t("wd.making"), async () => {
              const { bookToDocx } = await import("../project/export-docx");
              return { ...(await bookToDocx(source, book.path)), mime: DOCX };
            })
            .then(() => {
              if (host.hints && !tipOnScreen(this.panel.ownerDocument) && claimTip(host.hints, "bs-word")) drawTip(tip, host.hints, "bs-word", (url) => host.openUrl(url));
            }),
      },
    });
    append(
      this.panel,
      h("section", { cls: "bs-section" }, h("h3", { text: t("wd.title") }), h("p", { text: t("wd.intro") }), h("div", { cls: "bs-bar" }, make), tip),
      this.back.draw({ host, source, ...book, paid: hasFeature(this.ctx.plan(), "wordReturn"), refresh: () => this.ctx.refresh() }),
    );
    if (this.held && this.panel.contains(this.held)) this.held.focus({ preventScroll: true });
    this.held = null;
  }
}
