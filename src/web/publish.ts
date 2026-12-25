// The "Publish checklist" window: what is still missing before the book goes to KDP, with a button
// to the place that fixes each item, and the steps to take on KDP afterwards. It is a native modal
// <dialog>, so the keyboard stays inside it and Esc closes it. It only draws; the rules are in project/checklist.ts.

import { clear, h } from "../app/dom";
import { claimTip, drawTip, tipOnScreen, type HintHost, type TipPlace } from "../app/pro-tip";
import { t, tn, getLocale } from "../app/ui-i18n";
import { publishChecklist, type BuiltFacts, type CheckItem, type FixPlace } from "../project/checklist";
import { bindingOf } from "../engine/trims";
import type { Project } from "../project/model";

export interface PublishDeps {
  project(): Project | null;
  facts(): BuiltFacts | null;
  /** Close the window and take the person to the place that fixes the item. */
  go(place: FixPlace): void;
  /** Where the Pro tip keeps its dates; without it there is no tip. */
  hints?: HintHost;
  openUrl?(url: string): void;
}

/**
 * The one Pro tip of the window, or null: a hardcover book (hardcover editions), a book that is ready (sales
 * kit), or any book (an EPUB for each store). Only a place that is due (14 days) counts.
 */
export function publishTipPlace(project: Project, ready: boolean, due: (place: TipPlace) => boolean): TipPlace | null {
  const order: TipPlace[] = [];
  if (bindingOf(project.settings.binding) === "hardcover") order.push("bsweb-hardcover");
  if (ready) order.push("bsweb-kit");
  order.push("bsweb-store");
  return order.find(due) ?? null;
}

const MESSAGE = (item: CheckItem): string => {
  switch (item.id) {
    case "chapters":
      if (item.status === "ok") return t("pub.i.chapters.ok");
      return item.n ? tn("pub.i.chaptersEmpty", item.n) : t("pub.i.chaptersNone");
    case "problems":
      return item.status === "ok" ? t("pub.i.problemsOk") : item.n === undefined ? t("pub.i.notBuilt") : tn("pub.i.problems", item.n);
    case "alt":
      return item.status === "ok" ? t("pub.i.altOk") : item.n === undefined ? t("pub.i.notBuilt") : tn("pub.i.alt", item.n);
    default:
      return t(`pub.i.${item.id}.${item.status === "ok" ? "ok" : "no"}`);
  }
};

const GUIDE = { en: "en/format-a-book-for-kdp/", es: "es/como-formatear-un-libro-para-kdp/" };

/** The summary line, the list of items and the spine note, as the window and the first-book guide both show them. */
export function renderChecklist(project: Project, facts: BuiltFacts | null, go: (place: FixPlace) => void): HTMLElement[] {
  const list = publishChecklist(project, facts);
  const rows = list.items.map((item) => {
    const mark = item.status === "ok" ? t("pub.done") : item.status === "todo" ? t("pub.todo") : t("pub.tip");
    const li = h(
      "li",
      { cls: `pub-item pub-${item.status}` },
      h("span", { cls: "pub-mark", text: mark }),
      h("span", { cls: "pub-text", text: MESSAGE(item) }),
    );
    if (item.status !== "ok" && item.fix) {
      const fix = item.fix;
      li.appendChild(h("button", { text: t(`pub.fix.${fix}`), attr: { type: "button" }, on: { click: () => go(fix) } }));
    }
    return li;
  });
  const out = [
    h("p", { cls: list.ready ? "pub-summary pub-ready" : "pub-summary", text: list.ready ? t("pub.ready") : t("pub.notReady"), attr: { role: "status" } }),
    h("ul", { cls: "pub-list", attr: { "aria-label": t("pub.title") } }, ...rows),
  ];
  const f = list.facts;
  if (f) out.push(h("p", { cls: "pub-spine", text: t("pub.spine", { pages: f.pages, spine: f.spine.toFixed(3) }) }));
  return out;
}

/** Open the window; it removes itself from the page when it closes. */
export function showPublishChecklist(deps: PublishDeps, opener?: HTMLElement): void {
  const project = deps.project();
  if (!project) return;
  const dialog = h("dialog", { cls: "pub-dialog", attr: { "aria-labelledby": "pub-title" } });
  const lang = getLocale();
  const [summary, items, ...spine] = renderChecklist(project, deps.facts(), (fix) => (dialog.close(), deps.go(fix)));
  const steps = h("ol", { cls: "pub-steps" }, ...(["pub.step1", "pub.step2", "pub.step3", "pub.step4", "pub.step5"] as const).map((k) => h("li", { text: t(k) })));
  const content = [h("h2", { text: t("pub.title"), attr: { id: "pub-title" } }), summary, items, ...spine];
  content.push(
    h("h3", { text: t("pub.stepsTitle") }),
    steps,
    h("p", null, h("a", { text: t("pub.guide"), attr: { href: GUIDE[lang === "es" ? "es" : "en"], target: "_blank", rel: "noopener" } })),
    h("div", { cls: "pub-actions" }, h("button", { cls: "mod-cta", text: t("pub.close"), attr: { type: "button" }, on: { click: () => dialog.close() } })),
  );
  // One Pro tip, below the steps, claimed when the window opens (nothing else on screen may show one).
  if (deps.hints && !tipOnScreen(document)) {
    const hints = deps.hints;
    const place = publishTipPlace(project, summary.classList.contains("pub-ready"), (p) => claimTip(hints, p));
    if (place) {
      const holder = h("div");
      drawTip(holder, hints, place, (url) => (deps.openUrl ? deps.openUrl(url) : void window.open(url, "_blank", "noopener")));
      content.splice(content.length - 1, 0, ...Array.from(holder.children) as HTMLElement[]);
    }
  }
  clear(dialog);
  dialog.append(...content);
  dialog.addEventListener("close", () => {
    dialog.remove();
    opener?.focus();
  });
  document.body.appendChild(dialog);
  dialog.showModal();
}
