// The web app: the same studio as the Obsidian plugin, reading a folder of
// Markdown notes from the computer (or the bundled sample book). Notes are read
// in the browser and outputs are downloaded; nothing is uploaded anywhere.

import { append, clear, h, setElementFactory } from "../app/dom";
import type { BookChoice, Dialog, NoteEdit, OutputFile, Store, StudioHost } from "../app/host";
import { renderLicensePanel } from "../app/license-panel";
import { LicenseManager } from "../app/license-manager";
import { backupDue } from "../project/backup";
import { filesToProjects, type ImportFiles, type ImportResult, type OpenOptions } from "../project/from-vault";
import { createProject, renameProject } from "../project/ops";
import { startSettings } from "../project/start-link";
import { exportZip, importZip, zipName } from "../project/zip";
import { BOLD_LINES, projectFromText } from "../project/import-text";
import { exportLibrary, planRestore, readLibrary, type Library } from "../project/library";
import { readMoveConfig, receiveBooks, sendBooks } from "./move";
import { remoteLayout } from "./layout-remote";
import { registerPwa } from "./pwa";
import type { ProAccess } from "./pro-access";
import { keyFromHash } from "./pro-shop";
import { showSearch } from "./search";
import { themeThumbnail } from "./theme-thumbs";
import { Wizard } from "./wizard";
import { showVersions } from "./versions";
import { makeSnapshot, restoreSnapshot, sameContent, contentOf, type SnapshotKind } from "../project/snapshots";
import { replaceAll } from "../project/search";
import { Workspace } from "./workspace";
import { projectToVault, withNotes, type ProjectVault } from "../project/to-vault";
import type { Project } from "../project/model";
import { webFetch } from "./net";
import { fetchPost } from "./post";
import { readLocal, writeLocal } from "./storage";
import { renderProjects } from "./projects";
import { mountCatalogPanel } from "../app/catalog-panel";
import { adoptOldKeys, projectKey } from "./book-keys";
import { openCoverEditor } from "./cover-editor";
import { coverThumbnail, designFor } from "./cover-thumbs";
import { showPublishChecklist } from "./publish";
import { deleteProject, deleteSnapshot, getHandle, getProject, listProjects, listSnapshots, putProject, putSnapshot, saveProject, setHandle } from "./store";
import { hintHostFromStore } from "../app/pro-tip";
import { PRO_SHOP } from "../config";
import { Studio } from "../app/studio";
import { detectLocale, isLocale, setLocale, t, type Locale } from "../app/ui-i18n";
import { createDiagramRenderer } from "../app/diagram-render";
import type { VaultSource } from "../engine/book";
import type { SourceRef } from "../engine/model";
import type { FontFile } from "../engine/fonts";
import { longformLink, longformProject, longformTitle } from "../engine/longform";
import { fmString, isManifestFrontmatter } from "../engine/manifest";
import { splitFrontmatter } from "../engine/markdown";
import { createResolver } from "../engine/resolve";

// The web app has a single window, so it uses the page's document (Obsidian's activeDocument doesn't exist here).
const doc: Document = window.document;

// Where this page's own files are: next to it, or under pro/<version>/ when it is the Pro edition this browser keeps.
const PACK = doc.querySelector<HTMLMetaElement>('meta[name="bs-pack"]')?.content ?? "";
const FILES = new URL(PACK ? `pro/${PACK}/` : "./", doc.baseURI);

/** The key a purchase email's link carries after #, taken out of the address bar at once. */
function takeLinkKey(): string | null {
  const key = PRO_SHOP ? keyFromHash(location.hash) : null;
  if (key) history.replaceState(history.state, "", location.pathname + location.search);
  return key;
}
const linkKey = takeLinkKey();

// ── Folders ──

interface Folder {
  name: string;
  paths: string[];
  file(path: string): Promise<Blob>;
  sample?: boolean;
}

const WANTED = /\.(md|markdown|png|jpe?g|gif|webp|svg)$/i;
const SKIP_DIR = /^(\.|node_modules$)/;

// The File System Access API isn't in TypeScript's DOM types yet.
interface FileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}
interface DirHandle {
  kind: "directory";
  name: string;
  entries(): AsyncIterableIterator<[string, FileHandle | DirHandle]>;
  queryPermission?(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" }): Promise<PermissionState>;
}
type PickerWindow = Window & { showDirectoryPicker?: (o?: { id?: string; mode?: "read" }) => Promise<DirHandle> };

async function folderFromHandle(dir: DirHandle): Promise<Folder> {
  const files = new Map<string, FileHandle>();
  const walk = async (d: DirHandle, prefix: string, depth: number) => {
    if (depth > 12) return;
    for await (const [name, handle] of d.entries()) {
      if (handle.kind === "directory") {
        if (!SKIP_DIR.test(name)) await walk(handle, `${prefix}${name}/`, depth + 1);
      } else if (WANTED.test(name)) files.set(prefix + name, handle);
    }
  };
  await walk(dir, "", 0);
  // Each read gets the file as it is now, so Rebuild picks up edits.
  return { name: dir.name, paths: [...files.keys()], file: (p) => need(files.get(p), p).getFile() };
}

function folderFromFiles(list: FileList): Folder {
  const files = new Map<string, File>();
  let name = "Folder";
  for (const f of Array.from(list)) {
    const rel = f.webkitRelativePath || f.name;
    const parts = rel.split("/");
    if (parts.length > 1) name = parts[0];
    const path = parts.length > 1 ? parts.slice(1).join("/") : rel;
    if (parts.slice(1, -1).some((p) => SKIP_DIR.test(p)) || !WANTED.test(path)) continue;
    files.set(path, f);
  }
  return { name, paths: [...files.keys()], file: async (p) => need(files.get(p), p) };
}

// The bundled sample books; `?sample=leyendas` opens the Spanish one (the guides link to it).
const SAMPLES = ["oz", "leyendas"];

function sampleName(): string {
  const asked = new URLSearchParams(location.search).get("sample") ?? "";
  return SAMPLES.includes(asked) ? asked : SAMPLES[0];
}

async function sampleFolder(): Promise<Folder> {
  const base = new URL(`sample/${sampleName()}/`, doc.baseURI);
  const res = await webFetch(new URL("files.json", base));
  if (!res.ok) throw new Error(t("web.sampleFailed"));
  const paths = (await res.json()) as string[];
  return {
    name: "Sample",
    sample: true,
    paths,
    file: async (p) => {
      const r = await webFetch(new URL(p.split("/").map(encodeURIComponent).join("/"), base));
      if (!r.ok) throw new Error(t("web.missingSample", { path: p }));
      return r.blob();
    },
  };
}

function need<T>(v: T | undefined, path: string): T {
  if (v === undefined) throw new Error(t("web.notFound", { path }));
  return v;
}

function vaultFor(folder: Folder): VaultSource {
  return {
    read: async (p) => (await folder.file(p)).text(),
    readBinary: async (p) => new Uint8Array(await (await folder.file(p)).arrayBuffer()),
    resolve: createResolver(folder.paths),
    list: () => folder.paths,
  };
}

async function findBooks(folder: Folder): Promise<BookChoice[]> {
  const books: BookChoice[] = [];
  // Longform projects are books too, unless a book note already takes its chapters from them.
  const projects: BookChoice[] = [];
  const named = new Set<string>();
  const resolve = createResolver(folder.paths);
  for (const path of folder.paths) {
    if (!/\.(md|markdown)$/i.test(path)) continue;
    // Frontmatter sits at the top; a manifest's is rarely longer than this.
    const head = await (await folder.file(path)).slice(0, 65536).text();
    if (!head.startsWith("---")) continue;
    const { frontmatter } = splitFrontmatter(head);
    if (isManifestFrontmatter(frontmatter)) books.push({ path, title: fmString(frontmatter, "title") ?? path.replace(/^.*\//, "").replace(/\.md$/i, "") });
    else if (longformProject(frontmatter)) projects.push({ path, title: longformTitle(path, frontmatter) });
    const link = longformLink(frontmatter);
    const target = link ? resolve(link, path) : null;
    if (target) named.add(target);
  }
  books.push(...projects.filter((p) => !named.has(p.path)));
  return books.sort((a, b) => a.title.localeCompare(b.title));
}

// ── Settings ──

function localStore(): Store {
  const KEY = "book-studio";
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(readLocal(KEY) ?? "{}") as Record<string, unknown>;
  } catch {
    data = {};
  }
  return {
    get: <T>(k: string) => data[k] as T | undefined,
    set: (k, v) => {
      // Another tab may have saved something since (a Pro key, say): start from what is there now.
      try {
        data = JSON.parse(readLocal(KEY) ?? "null") as Record<string, unknown> | null ?? data;
      } catch {
        // Unreadable: keep what this page has.
      }
      if (v === undefined) delete data[k];
      else data[k] = v;
      writeLocal(KEY, JSON.stringify(data));
    },
  };
}

// ── UI pieces ──

// The web host's element factory, and the one place the web app creates elements. Obsidian's createEl helper
// does not exist in a browser, so the DOM API is the right call here (the directory scan reads src/web/ as
// plugin code and reports it; this app is not part of the plugin).
setElementFactory((tag) => doc.createElement(tag));

const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
const dialog = $<HTMLDialogElement>("dialog");

function showDialog(title: string, body: Node[], buttons: { label: string; value: string; primary?: boolean }[]): Promise<string> {
  if (dialog.open) dialog.close("cancel");
  $("dialog-title").textContent = title;
  const bodyEl = $("dialog-body");
  clear(bodyEl);
  append(bodyEl, ...body);
  const btns = $("dialog-buttons");
  clear(btns);
  for (const b of buttons) append(btns, h("button", { cls: b.primary ? "mod-cta" : undefined, text: b.label, attr: { value: b.value, type: "submit" } }));
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue || "cancel"), { once: true }));
}

function toast(message: string): void {
  const el = h("div", { cls: "app-toast", text: message });
  $("toasts").appendChild(el);
  window.setTimeout(() => el.remove(), 6000);
}

function download(file: OutputFile): void {
  const blob = new Blob([file.data as BlobPart], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const a = h("a", { attr: { href: url, download: file.name } });
  doc.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ── App ──

let folder: Folder | null = null;
// The book project that is open, if any (then `folder` is null): its notes are generated in memory.
let current: { project: Project; vault: ProjectVault } | null = null;
const store = localStore();

// The language: the saved choice, otherwise the browser's.
let locale: Locale = ((): Locale => {
  const saved = store.get<string>("lang");
  return isLocale(saved) ? saved : detectLocale(navigator.language);
})();
setLocale(locale);

const host: StudioHost = {
  kind: "web",
  source: () => (current ? current.vault : folder ? vaultFor(folder) : null),
  listBooks: () => (current ? Promise.resolve([{ path: current.vault.bookPath, title: current.vault.bookTitle }]) : folder ? findBooks(folder) : Promise.resolve([])),
  layout: remoteLayout(new URL("layout-worker.js", FILES)),
  // Mermaid is a chunk of its own, fetched only when a book has a diagram (the offline copy keeps it).
  diagrams: createDiagramRenderer(async () => {
    const { default: mermaid } = await import("mermaid");
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral", htmlLabels: false });
    return mermaid;
  }),
  loadFont: async (f: FontFile) => {
    const res = await webFetch(new URL(`fonts/${f}.ttf`, FILES));
    if (!res.ok) throw new Error(t("web.fontFailed", { font: f }));
    return new Uint8Array(await res.arrayBuffer());
  },
  save: async (file) => {
    download(file);
    // Every export keeps a version of the book as it was (unless it is the same as the last one).
    if (current) void saveVersion(current.project, "export", "", false);
    return t("web.downloaded", { name: file.name });
  },
  store,
  hints: hintHostFromStore(store),
  ask: async (d: Dialog) => {
    const buttons = [{ label: d.cancel ?? t("web.cancel"), value: "cancel" }];
    if (d.extra) buttons.push({ label: d.extra, value: "extra" });
    buttons.push({ label: d.ok, value: "ok", primary: true } as (typeof buttons)[number]);
    const r = await showDialog(d.title, d.message.split("\n\n").map((p) => h("p", { text: p })), buttons);
    return r === "ok" || r === "extra" ? r : "cancel";
  },
  notify: toast,
  openUrl: (url) => void window.open(url, "_blank", "noopener"),
  // Only a book project can be edited, so only then do the Problems list links.
  get openSource() {
    return current ? (src: SourceRef) => workspace.openSource(src) : undefined;
  },
  // An opened folder is only read.
  get writeNotes() {
    return current ? writeNotes : undefined;
  },
  openLicense: () => {
    if (PRO_SHOP) return void pro?.open();
    const box = h("div");
    renderLicensePanel(box, license, host, fetchPost);
    void showDialog("Book Studio Pro", [box], [{ label: t("web.done"), value: "ok", primary: true }]);
  },
  bookKey: (path) => (current ? projectKey(current.project.id) : `${folder?.name ?? ""}/${path}`),
  renderEmpty: (box) => {
    append(
      box,
      h("h2", { text: t("web.emptyTitle") }),
      h("p", { text: t("web.emptyHelp") }),
      h("div", { cls: "app-empty-actions" }, h("button", { cls: "mod-cta", text: t("web.openFolder"), on: { click: () => void pickFolder() } }), h("button", { text: t("web.trySample"), on: { click: () => void openSample() } })),
    );
  },
};

const license = new LicenseManager(host);
let studio = new Studio(host, $("studio"), license);

// The writing screen for book projects. The studio moves into its third column while a project is open.
const otherTabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("book-studio-books");
const workspace = new Workspace($("workspace"), {
  save: async (p, known) => {
    if (await saveProject(p, known)) toast(t("ver.otherTab"));
    otherTabs?.postMessage(p.id);
  },
  stored: getProject,
  changed: (project, saved) => {
    current = { project, vault: projectToVault(project) };
    // The book's note is named after its title: a new title is a new path.
    studio.scheduleBuild(saved ? 200 : 900, studio.bookPath !== current.vault.bookPath);
  },
  ask: (d) => host.ask(d),
  notify: toast,
  plan: () => license.plan(),
  cover: (opener) =>
    void openCoverEditor(
      {
        project: () => current?.project ?? null,
        change: (next) => workspace.applyProject(next),
        base: () => studio.coverBase(),
        plan: () => license.plan(),
        save: (file) => host.save(file),
        notify: toast,
        ask: (d) => host.ask(d),
      },
      opener,
    ),
  publish: () =>
    showPublishChecklist(
      {
        project: () => current?.project ?? null,
        facts: () => studio.publishFacts(),
        hints: host.hints,
        openUrl: (url) => host.openUrl(url),
        go: (place) => {
          if (place === "problems") {
            workspace.reveal("book");
            studio.showProblems();
          } else workspace.reveal(place);
        },
      },
      document.getElementById("ws-publish-btn") ?? undefined,
    ),
  versions: () =>
    showVersions(
      {
        project: () => current?.project ?? null,
        list: async () => (current ? listSnapshots(current.project.id) : []),
        save: async (name) => void (current && (await saveVersion(current.project, "manual", name, true))),
        restore: async (s) => {
          if (!current) return;
          await saveVersion(current.project, "before-restore", "", true);
          workspace.replaceProject(restoreSnapshot(current.project, s, Date.now()));
        },
        remove: (s) => deleteSnapshot(s.id),
        notify: toast,
      },
      document.getElementById("ws-versions-btn") ?? undefined,
    ),
  search: () =>
    showSearch(
      {
        project: () => current?.project ?? null,
        replaceAll: async (find, to, o) => {
          if (!current) return 0;
          const r = replaceAll(current.project, find, to, o, Date.now());
          if (!r.count) return 0;
          await saveVersion(current.project, "before-replace", "", true);
          workspace.replaceProject(r.project);
          return r.count;
        },
        open: (id) => workspace.openChapter(id),
      },
      document.getElementById("ws-search-btn") ?? undefined,
    ),
  backup: (p) => backupProject(p),
  exportWord: (p) => exportWordFile(p),
  // The preview bar remembers theme and trim per book; a choice made in the book form must not be hidden by an older one.
  layoutChanged: (project, keys) => {
    const key = `settings:${projectKey(project.id)}`;
    const saved = store.get<Record<string, unknown>>(key);
    if (!saved) return;
    const rest = Object.fromEntries(Object.entries(saved).filter(([k]) => !keys.includes(k)));
    store.set(key, Object.keys(rest).length ? rest : undefined);
  },
});
// The first-book guide: four steps over the writing screen for a book that was just imported from the first screen.
const wizard = new Wizard($("wizard"), {
  project: () => workspace.current,
  change: (next, layout) => workspace.change(next, layout),
  plan: () => license.plan(),
  backup: (p) => void workspace.flush().then(() => backupProject(p)),
  pages: (width) => studio.firstPages(3, width),
  thumbnail: async (project, theme, trim, width) => themeThumbnail(project, theme, trim, await studio.fontSet(), width),
  coverThumbnail: async (id, width) => {
    const base = await studio.coverBase();
    return base ? coverThumbnail(base, id, width) : null;
  },
  coverDesign: async (id) => {
    const base = await studio.coverBase();
    return base ? designFor(base, id) : null;
  },
  moreDetails: () => workspace.reveal("details"),
  download: (kind) => void (kind === "pdf" ? studio.exportPdf() : kind === "cover" ? studio.exportCoverPdf() : studio.exportEpub()),
  facts: () => studio.publishFacts(),
  go: (place) => {
    if (place === "problems") {
      workspace.reveal("book");
      studio.showProblems();
    } else workspace.reveal(place);
  },
});
studio.onBuilt = () => wizard.refresh();
const studioParent = $("studio").parentElement as HTMLElement;
const studioNext = $("studio").nextSibling;

// Studio.refresh() reads the book source again when it resumes from listing the books. So a second book must not
// be opened while a refresh is still running, or the old refresh would build the old path from the new source.
let refreshing: Promise<void> = Promise.resolve();

function refreshStudio(): Promise<void> {
  refreshing = refreshing.then(() => studio.refresh());
  refreshing = refreshing.catch(() => undefined);
  return refreshing;
}

/** Put the studio in the writing screen (a project is open) or back in the page (a folder or the sample). */
function placeStudio(inWorkspace: boolean): void {
  const el = $("studio");
  if (inWorkspace) workspace.bookSlot.appendChild(el);
  else studioParent.insertBefore(el, studioNext);
}

// The page's own title (what search results show) stays while the sample is open.
const PAGE_TITLE_EN = doc.title;
const pageTitle = () => (locale === "en" ? PAGE_TITLE_EN : t("web.title"));

async function open(next: Folder): Promise<void> {
  await workspace.close();
  wizard.hide();
  await refreshing;
  placeStudio(false);
  current = null;
  folder = next;
  showStudio();
  doc.title = next.sample ? pageTitle() : t("web.pageTitle", { name: next.name });
  await refreshStudio();
}

// ── My books ──

function showStudio(): void {
  doc.body.classList.remove("is-first");
  $("projects").hidden = true;
  $("studio").hidden = false;
}

/** The book as it is stored now: another tab may have written in it since the list was drawn. */
async function asItIs(p: Project): Promise<Project> {
  return (await getProject(p.id).catch(() => undefined)) ?? p;
}

/** Open a saved book: the studio reads the notes generated from it. */
async function openProject(listed: Project, report?: string[]): Promise<void> {
  await workspace.close();
  const project = await asItIs(listed);
  wizard.hide();
  await refreshing;
  folder = null;
  current = { project, vault: projectToVault(project) };
  // Comments and preview choices left under an earlier title of this book come back.
  const kept = JSON.parse(readLocal("book-studio") ?? "{}") as Record<string, unknown>;
  for (const [k, v] of adoptOldKeys(kept, project.id, current.vault.bookPath)) store.set(k, v);
  doc.title = t("web.pageTitle", { name: project.name });
  placeStudio(true);
  showStudio();
  workspace.open(project);
  wizard.show(report);
  await refreshStudio();
}

// ── Saved versions ──

/** Save a version of the book. An automatic one is skipped when nothing changed since the last version. */
async function saveVersion(p: Project, kind: SnapshotKind, name: string, force: boolean): Promise<void> {
  try {
    if (!force) {
      const last = (await listSnapshots(p.id))[0];
      if (last && sameContent(last.content, contentOf(p))) return;
    }
    await putSnapshot(makeSnapshot(p, kind, Date.now(), crypto.randomUUID(), name));
  } catch {
    // No storage for versions (private window): the book itself still works.
  }
}

/** Put changed chapter notes into the open book, after keeping a version of it; null when the book is not what they were made from. */
async function writeNotes(edits: NoteEdit[], why: string): Promise<(() => Promise<boolean>) | null> {
  if (!current) return null;
  const before = current.project;
  const next = await withNotes(before, current.vault, edits, Date.now());
  if (!next) return null;
  await saveVersion(before, "before-replace", why, true);
  if (current?.project !== before) return null;
  workspace.replaceProject(next);
  await workspace.flush();
  return async () => {
    if (!current || current.project.id !== next.id || !sameContent(contentOf(current.project), contentOf(next))) {
      toast(t("web.undoStale", { versions: t("ver.open") }));
      return false;
    }
    workspace.replaceProject({ ...before, updatedAt: Date.now() });
    await workspace.flush();
    return true;
  };
}

// ── Copies and imports ──

/** Every book with its saved versions and the settings, as one file. */
async function copyEverything(): Promise<Uint8Array> {
  await workspace.flush();
  const projects = await listProjects();
  const snapshots = (await Promise.all(projects.map((p) => listSnapshots(p.id)))).flat();
  const prefs = JSON.parse(readLocal("book-studio") ?? "{}") as Record<string, unknown>;
  return exportLibrary({ projects, snapshots, prefs });
}

async function backupAll(): Promise<void> {
  const data = await copyEverything();
  download({ name: `Book Studio books ${new Date().toISOString().slice(0, 10)}.zip`, data, mime: "application/zip" });
  for (const p of await listProjects()) store.set(`backup:${p.id}`, Date.now());
  toast(t("proj.backupAllDone"));
}

/** Put the books of a copy next to the ones here, never over them. */
async function restoreLibrary(lib: Library): Promise<number> {
  const plan = planRestore(await listProjects(), lib, newId, (name) => t("proj.copyName", { name }));
  for (const p of plan.projects) await putProject(p);
  for (const s of plan.snapshots) await putSnapshot(s);
  // Settings chosen here win over the ones in the copy.
  for (const [k, v] of Object.entries(plan.prefs)) if (store.get(k) === undefined) store.set(k, v);
  toast(plan.projects.length ? t("proj.restored", { n: plan.projects.length }) : t("proj.restoredNone"));
  return plan.projects.length;
}

/** Download a copy of a book as a zip and remember when. */
async function backupProject(p: Project): Promise<void> {
  const data = await exportZip(p);
  download({ name: zipName(p), data, mime: "application/zip" });
  store.set(`backup:${p.id}`, Date.now());
  toast(t("proj.backupDone", { name: p.name }));
}

/** Download a book as a Word file. The .docx is made in the browser, like the PDF and the EPUB. */
async function exportWordFile(p: Project): Promise<void> {
  const { projectToDocx } = await import("../project/export-docx");
  const data = await projectToDocx(p);
  const name = zipName(p).replace(/\.zip$/i, ".docx");
  download({ name, data, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  toast(t("proj.wordDone", { name: p.name }));
}

const newId = () => crypto.randomUUID();

const openOptions = (): OpenOptions => ({
  now: Date.now(),
  newId,
  language: locale === "es" ? "es" : "en",
  leaveOut: async (pages) => (await host.ask({ title: t("imp.n.askTitle"), message: t("imp.n.ask", { names: pages.join(", ") }), ok: t("imp.n.askOut"), cancel: t("imp.n.askIn") })) === "ok",
});

/** Save what an import found and say what happened (a Notion import says it in its own report). */
async function saveImported(r: ImportResult): Promise<void> {
  if (!r.projects.length) {
    toast(t("proj.importedNone"));
    return;
  }
  for (const p of r.projects) await putProject(p);
  if (r.notion) return;
  toast(r.projects.length === 1 ? t("proj.importedOne", { name: r.projects[0].name }) : t("proj.importedMany", { n: r.projects.length }));
  if (r.missing.length) toast(t("proj.importMissing", { n: r.missing.length }));
  if (r.skipped.length) toast(t("proj.importSkipped", { keys: [...new Set(r.skipped)].join(", ") }));
  // Names of notes are worth more than a passing message.
  if (r.warnings) await host.ask({ title: t("imp.reportTitle"), message: r.warnings.join("\n\n"), ok: t("imp.reportOk") });
}

function filesOf(f: Folder): ImportFiles {
  return { paths: f.paths, text: async (p) => (await f.file(p)).text(), bytes: async (p) => new Uint8Array(await (await f.file(p)).arrayBuffer()) };
}

/** Ask for a folder without opening it in the studio. */
function chooseFolder(): Promise<Folder | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (picker) {
    return picker({ id: "book-studio", mode: "read" }).then(
      (dir) => folderFromHandle(dir),
      (e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return null;
        throw e;
      },
    );
  }
  return new Promise((resolve) => {
    const input = h("input", { attr: { type: "file", webkitdirectory: "", multiple: "", hidden: "" } });
    input.addEventListener("change", () => resolve(input.files?.length ? folderFromFiles(input.files) : null), { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

/** Seen-first-time stamp, so a brand-new book is not nagged about at once. */
function firstSeen(p: Project): number {
  const key = `seen:${p.id}`;
  const known = store.get<number>(key);
  if (known) return known;
  const now = Date.now();
  store.set(key, now);
  return now;
}

// Showing the list takes a moment; when two calls overlap (the page's own and a click), only the last one goes on.
let showing = 0;

/** Size and paper a link asked for (the site's KDP calculators send them); they apply to books made from this page. */
const startLink = startSettings(location.search);

async function showProjects(focus?: string): Promise<void> {
  const mine = ++showing;
  await workspace.close();
  wizard.hide();
  if (mine !== showing) return;
  placeStudio(false);
  $("studio").hidden = true;
  const box = $("projects");
  box.hidden = false;
  await renderProjects(
    box,
    {
      list: listProjects,
      create: async (name, template) => {
        const p = createProject({ id: crypto.randomUUID(), name, now: Date.now(), template, language: locale === "es" ? "es" : "en", firstChapterTitle: t("proj.firstChapter") });
        Object.assign(p.settings, startLink);
        await putProject(p);
        return p;
      },
      importManuscript: async ({ text, bytes, fileName, name, guide }) => {
        const opts = { id: crypto.randomUUID(), now: Date.now(), name, fileName, language: locale === "es" ? "es" : "en", guide };
        if (bytes) {
          // The readers (Word, LibreOffice, RTF) are loaded only when someone imports that kind of file.
          const { importFile } = await import("../project/import-file");
          const { projectFromImport } = await import("../project/import-text");
          const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
          let imported = await importFile(bytes, parse, fileName);
          // A Word file with its own styles for chapter titles: ask once, then read it again with them as titles.
          const own = imported.report.titleStyles;
          if (own.length) {
            const examples = (x: (typeof own)[number]): string => x.examples.map((e) => `“${e}”`).join(", ");
            const message = own[0].id === BOLD_LINES ? t("imp.styles.bold", { n: own[0].count, names: examples(own[0]) }) : t("imp.styles.message", { names: own.map((x) => `«${x.name}» (${examples(x)})`).join("; ") });
            const answer = await host.ask({ title: t("imp.styles.title"), message, ok: t("imp.styles.yes"), cancel: t("imp.styles.no") });
            if (answer === "ok") imported = await importFile(bytes, parse, fileName, { titleStyles: own.map((x) => x.id) });
          }
          const project = projectFromImport(imported, opts);
          Object.assign(project.settings, startLink);
          await putProject(project);
          return { project, notes: imported.notes, report: imported.report };
        }
        const { project, imported } = projectFromText(text ?? "", opts);
        Object.assign(project.settings, startLink);
        await putProject(project);
        return { project, notes: imported.notes };
      },
      rename: async (p, name) => {
        await putProject(renameProject(await asItIs(p), name, Date.now()));
        otherTabs?.postMessage(p.id);
      },
      remove: async (p) => deleteProject(p.id),
      open: (p, report) => void openProject(p, report),
      ask: (d) => host.ask(d),
      notify: toast,
      backup: async (p) => backupProject(await asItIs(p)),
      lastBackup: (p) => store.get<number>(`backup:${p.id}`),
      backupDue: (p) => backupDue(Date.now(), { lastBackup: store.get<number>(`backup:${p.id}`), firstSeen: firstSeen(p), updatedAt: p.updatedAt }),
      backupAll,
      importZip: async (file, own = {}) => {
        const lib = await readLibrary(file);
        if (lib) {
          await restoreLibrary(lib);
          return null;
        }
        const r = await importZip(file, openOptions());
        if (r.notion) {
          for (const p of r.projects) Object.assign(p.settings, startLink);
          if (r.projects.length === 1) r.projects = r.projects.map((p) => ({ ...(own.name ? renameProject(p, own.name, p.updatedAt) : p), ...(own.guide ? { onboarding: 1 as const } : {}) }));
        }
        await saveImported(r);
        return r;
      },
      importFolder: async () => {
        const f = await chooseFolder();
        if (!f) return null;
        const r = await filesToProjects(filesOf(f), openOptions());
        await saveImported(r);
        return r;
      },
      sample: () => void openSample(),
      catalog: (box, back) => void mountCatalogPanel(box, { studio: host, close: back, plan: () => license.plan() }),
      persisted: async () => {
        try {
          return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false;
        } catch {
          return false;
        }
      },
    },
    focus ?? "title",
  );
}

async function openSample(): Promise<void> {
  try {
    await open(await sampleFolder());
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}

async function pickFolder(): Promise<void> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) {
    $<HTMLInputElement>("folder-input").click();
    return;
  }
  try {
    const dir = await picker({ id: "book-studio", mode: "read" });
    await setHandle("folder", dir);
    await open(await folderFromHandle(dir));
    updateReopen(dir);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return;
    toast(e instanceof Error ? e.message : String(e));
  }
}

let reopenDir: DirHandle | undefined;

function updateReopen(dir: DirHandle | undefined): void {
  reopenDir = dir;
  const btn = $<HTMLButtonElement>("reopen-folder");
  btn.hidden = !dir;
  if (dir) btn.textContent = t("web.reopen", { name: dir.name });
}

// ── Language ──

/** Put the page's own texts (header, buttons, title) in the chosen language. */
function applyPageText(): void {
  doc.documentElement.lang = locale;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-i18n]"))) el.textContent = t(el.dataset.i18n as Parameters<typeof t>[0]);
  $("nav-source").setAttribute("aria-label", t("web.bookSource"));
  $("nav-guides").setAttribute("aria-label", t("web.guidesNav"));
  $("lang").setAttribute("aria-label", t("web.language"));
  $("noscript").textContent = t("web.noscript");
  doc.querySelector("#meta-description")?.setAttribute("content", t("web.description"));
  $("help-link").setAttribute("href", locale === "es" ? "es/ayuda/" : "en/help/");
  // The first guides link goes to the English pages; say so for screen readers when the app is in another language.
  if (locale !== "en") $("guides-en").setAttribute("lang", "en");
  else $("guides-en").removeAttribute("lang");
  doc.title = current ? t("web.pageTitle", { name: current.project.name }) : folder && !folder.sample ? t("web.pageTitle", { name: folder.name }) : pageTitle();
  updateReopen(reopenDir);
  workspace.rerender();
  wizard.show();
  if (!$("projects").hidden) void showProjects();
}

/** Switch language and draw the studio again; the open folder and book stay as they are. */
async function changeLocale(next: Locale): Promise<void> {
  if (next === locale) return;
  locale = next;
  store.set("lang", next);
  setLocale(next);
  applyPageText();
  const book = studio.bookPath;
  if (book) store.set("lastBook", book);
  studio.dispose();
  studio = new Studio(host, $("studio"), license);
  studio.onBuilt = () => wizard.refresh();
  await refreshStudio();
}

// Best effort: keep the last words if the page is closed while a save is waiting.
window.addEventListener("pagehide", () => void workspace.flush());
// A phone may close a page it has put aside without a word, and a page that slept heard nothing from the other tabs.
doc.addEventListener("visibilitychange", () => void (doc.hidden ? workspace.flush() : workspace.refresh()));
otherTabs?.addEventListener("message", (e) => {
  if (e.data === workspace.current?.id) void workspace.refresh();
});

const langSelect = $<HTMLSelectElement>("lang");
langSelect.value = locale;
langSelect.addEventListener("change", () => void changeLocale(isLocale(langSelect.value) ? langSelect.value : "en"));

$("open-folder").addEventListener("click", () => void pickFolder());
$("open-sample").addEventListener("click", () => void openSample());
// Already on the list: leave it as it is, so what someone has started typing is not drawn over.
$("open-projects").addEventListener("click", () => {
  if (!$("projects").hidden) $("proj-title")?.focus();
  else void showProjects();
});
$<HTMLInputElement>("folder-input").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (input.files?.length) void open(folderFromFiles(input.files));
  input.value = "";
});
$("reopen-folder").addEventListener("click", () => {
  void (async () => {
    const dir = await getHandle<DirHandle>("folder");
    if (!dir) return;
    const granted = (await dir.queryPermission?.({ mode: "read" })) === "granted" || (await dir.requestPermission?.({ mode: "read" })) === "granted";
    if (granted) await open(await folderFromHandle(dir));
  })();
});

// ── A new address ──

/** On the old address: say where the app lives now and offer to take the books there. */
function showMoved(to: string): void {
  const site = new URL(to).host;
  const move = (e: Event) => {
    const button = e.currentTarget as HTMLButtonElement;
    button.disabled = true;
    toast(t("move.moving"));
    void sendBooks(to, copyEverything)
      .then(
        (n) => toast(n ? t("move.done", { n, site }) : t("move.already", { site })),
        () => toast(t("move.failed", { site })),
      )
      .finally(() => (button.disabled = false));
  };
  const bar = h(
    "div",
    { cls: "app-moved", attr: { id: "moved-bar", role: "region", "aria-label": t("move.label") } },
    h("p", { text: t("move.text", { site }) }),
    h("button", { cls: "mod-cta", text: t("move.go"), attr: { type: "button", id: "move-go" }, on: { click: move } }),
    h("button", { text: t("proj.backupAll"), attr: { type: "button", id: "move-copy" }, on: { click: () => void backupAll().catch((e: unknown) => toast(t("proj.failed", { error: e instanceof Error ? e.message : String(e) }))) } }),
    h("a", { text: t("move.open", { site }), attr: { href: to } }),
  );
  doc.body.insertBefore(bar, doc.body.firstChild);
}

/** A bar at the top of the page with one button. */
function showBar(id: string, text: string, label: string, run: () => void): void {
  const bar = h("div", { cls: "app-update", attr: { id, role: "status" } }, h("span", { text }), h("button", { cls: "mod-cta", text: label, attr: { type: "button" }, on: { click: run } }));
  doc.body.insertBefore(bar, doc.body.firstChild);
}

// Offline: save the app on the device, and offer a new version without reloading under the person's hands.
registerPwa({
  quiet: PACK !== "",
  ready: () => toast(t("pwa.ready")),
  update: (apply) => {
    if (!doc.getElementById("update-bar")) showBar("update-bar", t("pwa.update"), t("pwa.reload"), () => void workspace.flush().finally(apply));
  },
});

// ── Book Studio Pro ──

// Only in a build that names a shop; without one nothing below runs and no shop is ever contacted.
let pro: ProAccess | null = null;

async function startPro(): Promise<void> {
  // The build flag itself, not PRO_SHOP: only then does esbuild leave the file out of a build without a shop.
  const module = __PRO_SHOP__ ? await import("./pro-access") : null;
  if (!module) return;
  const access = new module.ProAccess({
    shop: PRO_SHOP,
    base: new URL("./", doc.baseURI).href,
    pack: PACK,
    // Read afresh: another tab may have changed the key since this page opened.
    store: { set: (k, v) => store.set(k, v), get: (k) => localStore().get(k) },
    fetcher: webFetch,
    show: (title, body) => void showDialog(title, [body], [{ label: t("pub.close"), value: "ok" }]),
    notify: toast,
    openUrl: (url) => host.openUrl(url),
    flush: async () => {
      await workspace.flush();
      return !workspace.unsaved;
    },
    offer: (text, label, run) => {
      doc.getElementById("pro-bar")?.remove();
      showBar("pro-bar", text, label, run);
    },
  });
  pro = access;
  const label = PACK ? "proweb.buttonOn" : "proweb.button";
  const title = doc.querySelector(".app-title");
  if (PACK && title) title.textContent = "Book Studio Pro";
  $("nav-source").appendChild(h("button", { text: t(label), attr: { type: "button", id: "open-pro", "data-i18n": label }, on: { click: () => access.open() } }));
  window.addEventListener("hashchange", () => {
    const key = takeLinkKey();
    if (key) void access.start(key);
  });
  access.sayEnded();
  await access.start(linkKey);
}

void (async () => {
  applyPageText();
  updateReopen(await getHandle<DirHandle>("folder"));
  // First thing a visitor sees: their own books, or when they have none, the promise and a place to drop their Word file.
  // A link that names a sample (the guides use them) opens that sample; `?start=import` goes to the file chooser.
  const params = new URLSearchParams(location.search);
  if (params.has("sample")) await openSample();
  else await showProjects(params.get("start") === "import" ? "import" : undefined);
  if (PRO_SHOP) void startPro();
  const move = await readMoveConfig(webFetch, doc.baseURI);
  if (move.to) showMoved(move.to);
  if (move.from && params.has("receive")) {
    receiveBooks(move.from, async (bytes) => {
      const lib = await readLibrary(bytes);
      const added = lib ? await restoreLibrary(lib) : 0;
      await showProjects();
      return added;
    });
  }
})();
