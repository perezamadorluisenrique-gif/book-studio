// The "My books" screen of the web app: create a book (blank or from the Starter Book template),
// see the list, open, rename or delete one. It draws the screen and calls back; it saves nothing itself.

import { FREE_EDITION } from "../config";
import { append, clear, h } from "../app/dom";
import { PRO_INCLUDED } from "../edition";
import type { Dialog } from "../app/host";
import { t, tn, getLocale } from "../app/ui-i18n";
import type { NotionReport } from "../project/from-notion";
import type { ImportResult } from "../project/from-vault";
import type { DocxReport } from "../project/import-docx";
import { DOCUMENT_EXTENSION } from "../project/import-file";
import type { Project } from "../project/model";
import { TEMPLATE_IDS, isTemplateId, type TemplateId } from "../project/templates";

declare const __PRO_SHOP__: string;

export interface ProjectsDeps {
  list(): Promise<Project[]>;
  create(name: string, template: boolean | TemplateId): Promise<Project>;
  /** Make a book from a manuscript: pasted text, or a file (`bytes` for a .docx, .odt or .rtf, `text` for .md/.txt). */
  importManuscript(input: { text?: string; bytes?: Uint8Array; fileName: string; name: string; guide?: boolean }): Promise<{ project: Project; notes: string[]; report?: DocxReport }>;
  rename(p: Project, name: string): Promise<void>;
  remove(p: Project): Promise<void>;
  /** Open a book; `report` is what a Word import left out, for the first-book guide to show. */
  open(p: Project, report?: string[]): void;
  ask(d: Dialog): Promise<"ok" | "cancel" | "extra">;
  notify(message: string): void;
  /** Download a copy of the book as a .zip. */
  backup(p: Project): Promise<void>;
  /** When the book was last downloaded, if ever. */
  lastBackup(p: Project): number | undefined;
  /** True when the book changed and its last copy is over a week old. */
  backupDue(p: Project): boolean;
  /** Download every book, with its saved versions, as one file. */
  backupAll(): Promise<void>;
  /** Make books from a .zip (a copy, a Notion export or any zipped folder of notes). Null for a copy of every book. */
  importZip(file: File, own?: { name?: string; guide?: boolean }): Promise<ImportResult | null>;
  /** Ask for a folder of Markdown notes and make a book from it. */
  importFolder(): Promise<ImportResult | null>;
  /** Open the bundled sample book. */
  sample(): void;
  /** Whether the browser promised to keep the books (false: it may clear them when space is short). */
  persisted(): Promise<boolean>;
  /** Pro: open the catalog screen in `box`; the screen's back button redraws this one. Absent in the free edition. */
  catalog?(box: HTMLElement, back: () => void): void;
}

const ACCEPT = ".zip,application/zip,.md,.markdown,.txt,.docx,.odt,.rtf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/rtf,text/rtf";

/** The headline, a drop zone for the manuscript and a link to a sample, for a person who has no books yet. */
function drawLanding(deps: ProjectsDeps, give: (file: File) => void): { el: HTMLElement; drop: HTMLElement; input: HTMLInputElement } {
  const input = h("input", { attr: { type: "file", accept: ACCEPT, hidden: "", tabindex: "-1", "aria-label": t("land.dropLabel") } });
  const drop = h("div", { cls: "land-drop", attr: { role: "button", tabindex: "0", id: "land-drop" } }, h("span", { cls: "land-button", text: t("land.button") }), h("span", { text: t("land.dropHint") }));
  const take = (file: File | undefined) => {
    if (!file) return;
    if (/\.(docx|odt|rtf|md|markdown|txt|zip)$/i.test(file.name)) give(file);
    else deps.notify(t("land.badFile"));
  };
  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    take(file);
  });
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("is-over");
    take(e.dataTransfer?.files?.[0]);
  });
  const el = h(
    "section",
    { cls: "land", attr: { "aria-labelledby": "land-title" } },
    h("h2", { text: t("land.title"), attr: { id: "land-title" } }),
    h("p", { cls: "land-lead", text: t(FREE_EDITION ? "land.lead" : "proweb.lead") }),
    drop,
    input,
    h("p", { cls: "land-sample" }, h("button", { cls: "link-button", text: t("land.sample"), attr: { type: "button", id: "land-sample" }, on: { click: () => deps.sample() } })),
    landingPages(),
    landingPlans(),
  );
  return { el, drop, input };
}

/** A real Word file next to the pages Book Studio makes from it (pictures: scripts/landing-shots.ts). */
function landingPages(): HTMLElement {
  const lang = getLocale() === "es" ? "es" : "en";
  const figure = (name: "word" | "studio", alt: string, caption: string, width: string, height: string) =>
    h("figure", { cls: `land-${name}` }, h("img", { attr: { src: `img/landing-${lang}-${name}.webp`, alt, width, height } }), h("figcaption", { text: caption }));
  return h("div", { cls: "land-pages" }, figure("word", t("land.wordAlt"), t("land.wordCaption"), "612", "792"), figure("studio", t("land.pageAlt"), t("land.pageCaption"), "1200", "900"));
}

/** What is free and, only in a build where Pro can be bought for the web app, what Pro adds. */
function landingPlans(): HTMLElement {
  const lang = getLocale() === "es" ? "es" : "en";
  const plan = (title: string, keys: readonly Parameters<typeof t>[0][]) => h("section", { cls: "land-plan" }, h("h3", { text: title }), h("ul", null, ...keys.map((k) => h("li", { text: t(k) }))));
  const free = plan(t("land.freeTitle"), ["land.free1", "land.free2", "land.free3"]);
  if (!__PRO_SHOP__) return h("div", { cls: "land-plans" }, free);
  const pro = plan(t("land.proTitle"), ["land.pro1", "land.pro2", "land.pro3"]);
  pro.appendChild(h("p", null, h("a", { text: t("land.proMore"), attr: { href: `https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=app-home-${lang}`, target: "_blank", rel: "noopener" } })));
  return h("div", { cls: "land-plans" }, free, pro);
}

/** The report of a Word import as sentences. */
function reportLines(r: DocxReport): string[] {
  const out: string[] = [];
  const w = r.words;
  if (w.missing.length === 0) out.push(t("imp.r.wordsOk", { source: String(w.source), book: String(w.book) }));
  else {
    out.push(tn("imp.r.wordsMissing", w.missing.length, { source: String(w.source), book: String(w.book) }));
    for (const m of w.missing.slice(0, 5)) out.push(m.lugar ? t("imp.r.wordsAt", { text: m.texto, place: m.lugar }) : t("imp.r.wordsAtStart", { text: m.texto }));
    if (w.missing.length > 5) out.push(t("imp.r.wordsMore", { n: String(w.missing.length - 5) }));
  }
  for (const { code, count } of r.items) out.push(tn(`imp.r.${code}`, count));
  if (r.footnotes) out.push(tn("imp.r.footnotes", r.footnotes));
  if (r.images) out.push(tn("imp.r.images", r.images));
  return out;
}

/** The report of a Notion import as sentences. */
function notionLines(r: NotionReport): string[] {
  const out = [tn("imp.n.pages", r.pages)];
  if (r.missing.length) out.push(tn("imp.n.missing", r.missing.length, { names: some(r.missing) }));
  if (r.databases.length) out.push(tn("imp.n.databases", r.databases.length, { names: some(r.databases) }));
  if (r.properties) out.push(tn("imp.n.properties", r.properties));
  if (r.images) out.push(tn("imp.r.images", r.images));
  if (r.unsupportedImages) out.push(tn("imp.r.unsupportedImages", r.unsupportedImages));
  if (r.imagesNoAlt) out.push(tn("imp.r.imagesNoAlt", r.imagesNoAlt));
  return out;
}

const some = (names: string[]): string => names.slice(0, 5).join(", ") + (names.length > 5 ? "…" : "");

function fail(deps: ProjectsDeps, e: unknown): void {
  const m = e instanceof Error ? e.message : String(e);
  // The steps to export again take longer to read than a passing message lasts.
  if (m === "notion.html") {
    void deps.ask({ title: t("imp.title"), message: t(m), ok: t("imp.n.htmlOk") });
    return;
  }
  deps.notify(m === "docx.notDocx" || m === "docx.tooBig" || m === "odt.notOdt" || m === "rtf.notRtf" || m === "lib.newer" || m === "lib.damaged" ? t(m) : t("proj.failed", { error: m }));
}

// Each call draws the screen after reading the list; when two overlap, only the last one draws, so the form
// a person is filling in is never replaced by an older drawing.
let latest = 0;

/** Draw the whole screen inside `box`; call it again after anything changes. */
export async function renderProjects(box: HTMLElement, deps: ProjectsDeps, focus?: string): Promise<void> {
  const mine = ++latest;
  let projects: Project[] = [];
  try {
    projects = await deps.list();
  } catch (e) {
    fail(deps, e);
  }
  if (mine !== latest) return;
  const again = (f?: string) => void renderProjects(box, deps, f);
  // A quiet reminder (not a pop-up): which books have no recent copy, and whether the browser may clear them.
  const due = projects.filter((p) => deps.backupDue(p));
  const note = h("div", { cls: "proj-note", attr: { role: "status" } });
  if (due.length) note.appendChild(h("p", { text: t("proj.backupDue", { names: due.map((p) => `“${p.name}”`).join(", ") }) }));
  if (projects.length) {
    void deps.persisted().then((ok) => {
      if (!ok) note.appendChild(h("p", { text: t("proj.notPersisted") }));
    });
  }

  clear(box);
  // A first visit shows only what an author needs: the folder buttons come back once there is a book.
  box.ownerDocument.body.classList.toggle("is-first", !projects.length);
  const nameInput = h("input", { attr: { type: "text", id: "proj-name", autocomplete: "off", value: "" } });
  nameInput.placeholder = t("proj.defaultName");
  const radio = (value: string, label: string, checked: boolean) =>
    h("label", { cls: "proj-radio" }, h("input", { attr: { type: "radio", name: "proj-kind", value, checked } }), h("span", { text: label }));
  const form = h(
    "form",
    {
      cls: "proj-new",
      attr: { "aria-labelledby": "proj-new-title" },
      on: {
        submit: (ev: Event) => {
          ev.preventDefault();
          const picked = form.querySelector<HTMLInputElement>("input[name=proj-kind]:checked")?.value ?? "blank";
          const template = picked === "template" ? "starter" : isTemplateId(picked) ? picked : false;
          const name = nameInput.value.trim() || t("proj.defaultName");
          deps.create(name, template).then(
            (p) => {
              deps.notify(t("proj.created", { name: p.name }));
              deps.open(p);
            },
            (e: unknown) => fail(deps, e),
          );
        },
      },
    },
    h("h3", { text: t("proj.newTitle"), attr: { id: "proj-new-title" } }),
    h("label", { attr: { for: "proj-name" }, text: t("proj.name") }),
    nameInput,
    h("fieldset", null, h("legend", { text: t("proj.startFrom") }), radio("blank", t("proj.blank"), true), ...TEMPLATE_IDS.map((id) => radio(id === "starter" ? "template" : id, t(`proj.tpl.${id}`), false))),
    h("button", { cls: "mod-cta", text: t("proj.create"), attr: { type: "submit" } }),
  );

  /** After a .zip or a folder: a Notion book says what was left out; a book of our own is just in the list. */
  async function showImported(r: ImportResult | null, guide = false): Promise<void> {
    if (!r?.notion || !r.projects.length) {
      again("title");
      return;
    }
    const lines = notionLines(r.notion);
    const [first] = r.projects;
    const many = r.projects.length > 1;
    const done = many ? t("proj.importedMany", { n: r.projects.length }) : tn("imp.done", first.chapters.length, { name: first.name });
    if (guide && !many) {
      deps.notify(done);
      deps.open(first, lines);
      return;
    }
    await deps.ask({ title: t("imp.reportTitle"), message: `${done}\n\n${lines.map((l) => `• ${l}`).join("\n")}`, ok: many ? t("imp.n.toList") : t("imp.reportOk") });
    if (many) again("title");
    else deps.open(first);
  }

  const zipInput = h("input", { attr: { type: "file", accept: ".zip,application/zip", hidden: "", "aria-label": t("proj.importZip"), tabindex: "-1" } });
  zipInput.addEventListener("change", () => {
    const file = zipInput.files?.[0];
    zipInput.value = "";
    if (file) void deps.importZip(file).then(showImported, (e: unknown) => fail(deps, e));
  });
  const importBox = h(
    "div",
    { cls: "proj-bring", attr: { role: "group", "aria-labelledby": "proj-import-title" } },
    h("h3", { text: t("proj.importTitle"), attr: { id: "proj-import-title" } }),
    h("p", { text: t("proj.importHelp") }),
    h("button", { text: t("proj.importZip"), attr: { type: "button", id: "proj-import-zip" }, on: { click: () => zipInput.click() } }),
    h("button", { text: t("proj.importFolder"), attr: { type: "button", id: "proj-import-folder" }, on: { click: () => void deps.importFolder().then(showImported, (e: unknown) => fail(deps, e)) } }),
    zipInput,
  );
  const pasteBox = h("textarea", { attr: { id: "imp-text", rows: "6", "aria-describedby": "imp-hint" } });
  const fileInput = h("input", { attr: { type: "file", id: "imp-file", accept: ACCEPT, "aria-describedby": "imp-hint" } });
  const importName = h("input", { attr: { type: "text", id: "imp-name", autocomplete: "off", value: "" } });

  /** Make a book from a file or from pasted text, say what was left out, and open it. */
  async function importIt(file: File | undefined, pasted: string, title: string, guide = false): Promise<void> {
    try {
      const fileName = file?.name ?? "";
      if (file && /\.zip$/i.test(fileName)) {
        await showImported(await deps.importZip(file, { name: title, guide }), guide);
        return;
      }
      if (/\.doc$/i.test(fileName)) {
        deps.notify(t("imp.oldDoc"));
        return;
      }
      const isDocx = DOCUMENT_EXTENSION.test(fileName);
      const text = file && !isDocx ? await file.text() : file ? "" : pasted;
      if (!file && !text.trim()) {
        deps.notify(t("imp.empty"));
        return;
      }
      const bytes = file && isDocx ? new Uint8Array(await file.arrayBuffer()) : undefined;
      if (!bytes && !text.trim()) {
        deps.notify(t("imp.empty"));
        return;
      }
      const { project, notes, report } = await deps.importManuscript({ text: bytes ? undefined : text, bytes, fileName, name: title, guide });
      const done = tn("imp.done", project.chapters.length, { name: project.name });
      const extra = [notes.includes("front") ? t("imp.front", { title: project.chapters[0].title }) : notes.includes("intro") ? t("imp.intro") : "", ...(report ? reportLines(report) : [])].filter(Boolean);
      // The first-book guide shows what was left out on its first step; the plain form asks in a window.
      if (guide) {
        deps.notify(done);
        deps.open(project, extra);
        return;
      }
      if (extra.length) await deps.ask({ title: t("imp.reportTitle"), message: `${done}\n\n${extra.map((l) => `• ${l}`).join("\n")}`, ok: t("imp.reportOk") });
      else deps.notify(done);
      deps.open(project);
    } catch (e) {
      fail(deps, e);
    }
  }

  const importForm = h(
    "form",
    {
      cls: "proj-new proj-import",
      attr: { "aria-labelledby": "imp-title" },
      on: {
        submit: (ev: Event) => {
          ev.preventDefault();
          void importIt(fileInput.files?.[0], pasteBox.value, importName.value.trim());
        },
      },
    },
    h("h3", { text: t("imp.title"), attr: { id: "imp-title" } }),
    h("p", { cls: "proj-hint", text: t("imp.hint"), attr: { id: "imp-hint" } }),
    h("label", { attr: { for: "imp-file" }, text: t("imp.file") }),
    fileInput,
    h("label", { attr: { for: "imp-text" }, text: t("imp.paste") }),
    pasteBox,
    h("label", { attr: { for: "imp-name" }, text: t("imp.name") }),
    importName,
    h("button", { cls: "mod-cta", text: t("imp.go"), attr: { type: "submit" } }),
  );

  // The first thing a person with no books sees: the promise, and a place to drop the manuscript.
  const landing = projects.length ? null : drawLanding(deps, (file) => void importIt(file, "", "", true));

  const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" });
  const list = h("ul", { cls: "proj-list", attr: { "aria-label": t("proj.listLabel") } });
  for (const p of projects) list.appendChild(row(p));

  /** The warning a returning author should not miss, with the copy of everything next to it. */
  function keepSafe(): HTMLElement {
    const times = projects.map((p) => deps.lastBackup(p));
    // The copy that protects every book is as old as the oldest one.
    const all = times.every((n) => n !== undefined) ? Math.min(...(times)) : undefined;
    return h(
      "div",
      { cls: "proj-safe", attr: { role: "group", "aria-labelledby": "proj-safe-title" } },
      h("h3", { text: t("proj.safeTitle"), attr: { id: "proj-safe-title" } }),
      h("p", { cls: "proj-intro", text: t("proj.intro") }),
      h("button", { cls: "mod-cta", text: t("proj.backupAll"), attr: { type: "button", id: "proj-backup-all" }, on: { click: () => void deps.backupAll().then(() => again("title"), (e: unknown) => fail(deps, e)) } }),
      h("p", { cls: "proj-sub", text: all ? t("proj.backedUp", { date: date.format(all) }) : t("proj.safeNever") }),
    );
  }

  function row(p: Project): HTMLElement {
    const li = h("li", { cls: "proj-item", attr: { "data-id": p.id } });
    const last = deps.lastBackup(p);
    const info = h(
      "div",
      { cls: "proj-info" },
      h("strong", { cls: "proj-name", text: p.name }),
      h("span", { cls: "proj-sub", text: `${tn("proj.chapters", p.chapters.length)} · ${t("proj.updated", { date: date.format(p.updatedAt) })} · ${last ? t("proj.backedUp", { date: date.format(last) }) : t("proj.neverBackedUp")}` }),
    );
    const btn = (label: string, aria: string, fn: () => void, cls?: string) => h("button", { cls, text: label, attr: { type: "button", "aria-label": aria }, on: { click: fn } });
    const actions = h(
      "div",
      { cls: "proj-actions" },
      btn(t("proj.open"), t("proj.openLabel", { name: p.name }), () => deps.open(p), "mod-cta"),
      btn(t("proj.backup"), t("proj.backupLabel", { name: p.name }), () => {
        void deps.backup(p).then(
          () => again(`backup:${p.id}`),
          (e: unknown) => fail(deps, e),
        );
      }),
      btn(t("proj.rename"), t("proj.renameLabel", { name: p.name }), () => editing(li, p)),
      btn(t("proj.delete"), t("proj.deleteLabel", { name: p.name }), () => {
        void (async () => {
          const r = await deps.ask({ title: t("proj.deleteTitle"), message: t("proj.deleteMessage", { name: p.name }), ok: t("proj.deleteOk"), cancel: t("proj.cancel") });
          if (r !== "ok") return;
          try {
            await deps.remove(p);
            deps.notify(t("proj.deleted", { name: p.name }));
          } catch (e) {
            fail(deps, e);
          }
          again("new");
        })();
      }),
    );
    append(li, info, actions);
    return li;
  }

  /** Swap a row's name for a small form with the name to change. */
  function editing(li: HTMLElement, p: Project): void {
    const input = h("input", { attr: { type: "text", id: `proj-rename-${p.id}`, value: p.name, "aria-label": t("proj.newName") } });
    input.value = p.name;
    const f = h(
      "form",
      {
        cls: "proj-rename",
        on: {
          submit: (ev: Event) => {
            ev.preventDefault();
            const name = input.value.trim();
            void (async () => {
              if (name && name !== p.name) {
                try {
                  await deps.rename(p, name);
                  deps.notify(t("proj.renamed", { name }));
                } catch (e) {
                  fail(deps, e);
                }
              }
              again(`rename:${p.id}`);
            })();
          },
        },
      },
      input,
      h("button", { cls: "mod-cta", text: t("proj.save"), attr: { type: "submit" } }),
      h("button", { text: t("proj.cancel"), attr: { type: "button" }, on: { click: () => again(`rename:${p.id}`) } }),
    );
    clear(li);
    li.appendChild(f);
    input.focus();
    input.select();
  }

  append(
    box,
    ...(landing ? [landing.el] : []),
    h("h2", { text: t("proj.title"), attr: { id: "proj-title", tabindex: "-1" } }),
    projects.length ? null : h("p", { cls: "proj-intro", text: t("proj.intro") }),
    PRO_INCLUDED && deps.catalog ? h("p", null, h("button", { text: t("proj.catalog"), attr: { type: "button", id: "proj-catalog" }, on: { click: () => deps.catalog?.(box, () => again("title")) } })) : null,
    note,
    // A returning author sees their books first, with the one button that keeps them all safe.
    projects.length ? keepSafe() : null,
    projects.length ? list : null,
    form,
    importBox,
    importForm,
    projects.length ? null : h("p", { cls: "proj-none", text: t("proj.none") }),
  );

  // Put the keyboard focus somewhere sensible after a change.
  if (focus === "new") nameInput.focus();
  else if (focus?.startsWith("rename:")) box.querySelector<HTMLElement>(`[data-id="${focus.slice(7)}"] button:nth-of-type(3)`)?.focus();
  else if (focus?.startsWith("backup:")) box.querySelector<HTMLElement>(`[data-id="${focus.slice(7)}"] button:nth-of-type(2)`)?.focus();
  else if (focus === "import") {
    const target = landing ? landing.drop : fileInput;
    target.focus();
    // Browsers that allow it open the file chooser at once; most want a click first, and then the focus above is what we have.
    try {
      landing?.input.showPicker?.();
    } catch {
      // Needs a user gesture: the focused drop zone is the fallback.
    }
  } else if (focus === "title") box.querySelector<HTMLElement>("#proj-title")?.focus({ preventScroll: true });
}
