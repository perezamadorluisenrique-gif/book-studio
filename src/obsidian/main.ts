// The Obsidian plugin: a Book Studio view over the vault, commands for the
// common exports, and a settings tab for the export folder and the Pro key.

import { App, getLinkpath, loadMermaid, requestUrl, ItemView, Modal, normalizePath, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, type SettingDefinitionItem, type WorkspaceLeaf } from "obsidian";
import { FREE_EDITION, PRO_PREVIEW } from "../config";
import { append, h, setElementFactory } from "../app/dom";
import type { BookChoice, Dialog, NoteEdit, OutputFile, Store, StudioHost } from "../app/host";
import { mountCatalogPanel, type Disposer } from "../app/catalog-panel";
import { PRO_INCLUDED } from "../edition";
import { detectLocale, setLocale, t } from "../app/ui-i18n";
import { LicenseError, LicenseManager } from "../app/license-manager";
import { pickLicenseFile } from "../app/license-panel";
import { Studio } from "../app/studio";
import { movedKeys } from "../app/renamed";
import { createDiagramRenderer, type MermaidLike } from "../app/diagram-render";
import type { VaultSource } from "../engine/book";
import { PRO_FEATURES, type PaidFeature } from "../engine/entitlements";
import type { Post } from "../engine/license-online";
import { SALES_PAGE } from "../engine/pro-config";
import { longformBook, longformLink, longformProject, sceneFolderOf, type LongformProject } from "../engine/longform";
import { fmString, isManifestFrontmatter, manifestTemplate } from "../engine/manifest";
import type { SourceRef } from "../engine/model";
import { cleanHintSettings, HINT_DEFAULTS } from "../pro-hint";
import { loadBundledFont } from "./fonts";
import { bothOnNotice, inheritedSettings, siblingOf } from "./side-by-side";

/**
 * The view type and tab name are the plugin's id and name, so a second edition with its
 * own id runs side by side. Module-level because ItemView's constructor asks for them
 * before the view's own fields are set; each plugin has its own bundle, so one value.
 */
let viewType = "book-studio";
let viewName = "Book Studio";

interface Settings {
  exportFolder: string;
  author: string;
  /** The studio's own storage: license, free book, per-book choices, view options. */
  data: Record<string, unknown>;
  /** "Show Pro tips" and when each place last showed its tip (see src/pro-hint.ts). */
  proHints: boolean;
  proHintShown: Record<string, number>;
}

const DEFAULT_SETTINGS: Settings = { exportFolder: "Book Studio exports", author: "", data: {}, ...HINT_DEFAULTS, proHintShown: {} };

// Where Obsidian keeps its language. getLanguage() needs 1.8.7, newer than minAppVersion.
const LANGUAGE_KEY = "language";

export default class BookStudioPlugin extends Plugin {
  override settings: Settings = DEFAULT_SETTINGS;
  store!: Store;
  license!: LicenseManager;
  private saveTimer = 0;
  /** Mermaid blocks are drawn with Obsidian's own Mermaid, so the plugin bundles none. */
  private diagrams = createDiagramRenderer(async () => (await loadMermaid()) as MermaidLike);

  override async onload(): Promise<void> {
    viewType = this.manifest.id;
    viewName = this.manifest.name;
    setLocale(detectLocale(window.localStorage.getItem(LANGUAGE_KEY)));
    setElementFactory((tag) => createEl(tag));
    await this.loadSettings();
    await this.inheritFromSibling();
    this.store = {
      get: <T>(k: string) => this.settings.data[k] as T | undefined,
      set: (k, v) => {
        if (v === undefined) delete this.settings.data[k];
        else this.settings.data[k] = v;
        this.requestSave();
      },
    };
    this.license = new LicenseManager({ store: this.store });

    this.registerView(this.viewType, (leaf) => new StudioView(leaf, this));
    this.addRibbonIcon("book-open", t("obs.open", { name: this.manifest.name }), () => void this.openStudio());

    this.addCommand({ id: "open", name: t("obs.cmd.open"), icon: "book-open", callback: () => void this.openStudio() });
    this.addCommand({ id: "export-pdf", name: t("btn.pdf"), icon: "printer", callback: () => void this.withStudio((s) => s.exportPdf()) });
    this.addCommand({ id: "export-epub", name: t("btn.epub"), icon: "tablet-smartphone", callback: () => void this.withStudio((s) => s.exportEpub()) });
    if (PRO_INCLUDED) this.addCommand({ id: "catalog", name: t("obs.cmd.catalog"), icon: "library", callback: () => new CatalogModal(this.app, this).open() });
    if (!FREE_EDITION) this.addCommand({ id: "style-wall", name: t("obs.cmd.styles"), icon: "layout-grid", callback: () => void this.withStudio((s) => s.showStyleWall()) });
    if (!FREE_EDITION) this.addCommand({ id: "export-accessibility-report", name: t("obs.cmd.report"), icon: "accessibility", callback: () => void this.withStudio((s) => s.exportReport()) });
    this.addCommand({
      id: "create-book",
      name: t("obs.cmd.create"),
      icon: "book-plus",
      checkCallback: (checking) => {
        const folder = this.app.workspace.getActiveFile()?.parent;
        if (!folder) return false;
        if (!checking) void this.createBook(folder);
        return true;
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFolder) menu.addItem((item) => item.setTitle(t("obs.menu.create")).setIcon("book-plus").onClick(() => void this.createBook(file)));
        else if (file instanceof TFile && this.longformOf(file)) menu.addItem((item) => item.setTitle(t("obs.menu.longform")).setIcon("book-plus").onClick(() => void this.createLongformBook(file)));
      }),
    );

    // Live preview: rebuild when a note or image the book uses changes.
    this.registerEvent(this.app.vault.on("modify", (f) => this.fileChanged(f.path)));
    this.registerEvent(this.app.vault.on("delete", (f) => this.fileChanged(f.path)));
    this.registerEvent(this.app.vault.on("rename", (f, old) => this.fileRenamed(old, f.path)));
    // A note gaining or losing book: true changes the list of books.
    this.registerEvent(
      this.app.metadataCache.on("changed", (file, _data, cache) => {
        const manifest = isManifestFrontmatter(cache.frontmatter);
        for (const s of this.studios()) if (manifest || s.listsBook(file.path)) s.scheduleBuild(800, true);
      }),
    );

    this.addSettingTab(new BookStudioSettingTab(this.app, this));
    this.app.workspace.onLayoutReady(() => this.warnIfBothOn());
  }

  get viewType(): string {
    return viewType;
  }

  /** On the paid edition's first run, start from the free plugin's settings. */
  private async inheritFromSibling(): Promise<void> {
    const sibling = siblingOf(this.manifest.id);
    if (!sibling) return;
    const path = normalizePath(`${this.app.vault.configDir}/plugins/${sibling}/data.json`);
    try {
      if (!(await this.app.vault.adapter.exists(path))) return;
      const taken = inheritedSettings(this.manifest.id, await this.loadData(), JSON.parse(await this.app.vault.adapter.read(path)));
      if (!taken) return;
      this.settings = { ...DEFAULT_SETTINGS, ...taken, data: { ...((taken.data as Record<string, unknown> | undefined) ?? {}) }, ...cleanHintSettings(taken) };
      await this.saveData(this.settings);
    } catch {
      // Unreadable or not JSON: start from the defaults.
    }
  }

  private warnIfBothOn(): void {
    const enabled = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins?.enabledPlugins;
    const text = enabled ? bothOnNotice(this.manifest.id, enabled) : null;
    if (text) new Notice(text, 15000);
  }

  override onunload(): void {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.settings);
    }
  }

  async loadSettings(): Promise<void> {
    const saved = ((await this.loadData()) ?? {}) as Partial<Settings>;
    this.settings = { ...DEFAULT_SETTINGS, ...saved, data: { ...(saved.data ?? {}) }, ...cleanHintSettings(saved) };
  }

  override async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
  }

  requestSave(): void {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      void this.saveData(this.settings);
    }, 400);
  }

  private studios(): Studio[] {
    const out: Studio[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType(this.viewType)) {
      const view = leaf.view;
      if (view instanceof StudioView && view.studio) out.push(view.studio);
    }
    return out;
  }

  private fileChanged(path: string): void {
    for (const s of this.studios()) if (s.usesFile(path)) s.scheduleBuild(path === s.bookPath ? 600 : 1000, path === s.bookPath);
  }

  private fileRenamed(from: string, to: string): void {
    // The readers' comments and preview choices are kept under the book note's path, so they move with it.
    for (const [key, value] of movedKeys(this.settings.data, from, to)) this.store.set(key, value);
    for (const s of this.studios()) s.renamed(from, to);
    this.fileChanged(from);
  }

  async openStudio(): Promise<Studio | null> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(this.viewType)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: this.viewType, active: true });
    }
    await workspace.revealLeaf(leaf);
    const view = leaf.view;
    if (!(view instanceof StudioView)) return null;
    await view.ready;
    return view.studio;
  }

  private async withStudio(fn: (s: Studio) => Promise<void>): Promise<void> {
    const studio = await this.openStudio();
    if (studio) await fn(studio);
  }

  // ── Vault access ──

  vaultSource(): VaultSource {
    const { vault, metadataCache } = this.app;
    const file = (path: string) => {
      const f = vault.getAbstractFileByPath(path);
      if (!(f instanceof TFile)) throw new Error(`File not found: ${path}`);
      return f;
    };
    return {
      read: (p) => vault.cachedRead(file(p)),
      readBinary: async (p) => new Uint8Array(await vault.readBinary(file(p))),
      resolve: (target, from) => metadataCache.getFirstLinkpathDest(getLinkpath(target), from)?.path ?? null,
      list: () => vault.getMarkdownFiles().map((f) => f.path),
    };
  }

  listBooks(): BookChoice[] {
    const books: BookChoice[] = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (isManifestFrontmatter(fm)) books.push({ path: f.path, title: fmString(fm ?? {}, "title") ?? f.basename });
    }
    return books.sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Writes notes only where each still reads as it did, or none of them. Resolves to what puts them back. */
  async writeNotes(edits: NoteEdit[]): Promise<(() => Promise<boolean>) | null> {
    const { vault } = this.app;
    /** The note becomes `to` if it reads as `from`. */
    const swap = async (path: string, from: string, to: string): Promise<boolean> => {
      const f = vault.getAbstractFileByPath(path);
      if (!(f instanceof TFile)) return false;
      let same = false;
      await vault.process(f, (now) => {
        same = now === from;
        return same ? to : now;
      });
      return same;
    };
    const all = async (list: NoteEdit[]): Promise<boolean> => {
      for (const [i, e] of list.entries()) {
        if (await swap(e.path, e.from, e.to).catch(() => false)) continue;
        for (const d of list.slice(0, i)) await swap(d.path, d.to, d.from);
        return false;
      }
      return true;
    };
    const back = edits.map(({ path, from, to }) => ({ path, from: to, to: from }));
    return (await all(edits)) ? () => all(back) : null;
  }

  async saveOutput(out: OutputFile): Promise<string> {
    const { vault } = this.app;
    const folder = normalizePath(this.settings.exportFolder || DEFAULT_SETTINGS.exportFolder);
    if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    const path = normalizePath(`${folder}/${out.name}`);
    const existing = vault.getAbstractFileByPath(path);
    if (typeof out.data === "string") {
      if (existing instanceof TFile) await vault.modify(existing, out.data);
      else await vault.create(path, out.data);
    } else {
      const buf = out.data.buffer.slice(out.data.byteOffset, out.data.byteOffset + out.data.byteLength) as ArrayBuffer;
      if (existing instanceof TFile) await vault.modifyBinary(existing, buf);
      else await vault.createBinary(path, buf);
    }
    return t("obs.saved", { path });
  }

  async openSource(src: SourceRef): Promise<void> {
    const f = this.app.vault.getAbstractFileByPath(src.file);
    if (!(f instanceof TFile)) return;
    await this.app.workspace.getLeaf(false).openFile(f, { eState: { line: Math.max(0, src.line - 1) } });
  }

  openLicenseSettings(): void {
    // The settings API for opening a specific tab isn't public; fall back to a modal.
    new LicenseModal(this.app, this).open();
  }

  /** A note's Longform project, or null. */
  private longformOf(file: TFile): LongformProject | null {
    return longformProject(this.app.metadataCache.getFileCache(file)?.frontmatter);
  }

  /** The Longform project whose index or scenes are in this folder. */
  private longformIn(folder: TFolder): TFile | null {
    const here = folder.isRoot() ? "" : folder.path;
    const found = this.app.vault.getMarkdownFiles().filter((f) => {
      const project = this.longformOf(f);
      const parent = f.parent && !f.parent.isRoot() ? f.parent.path : "";
      return project && (parent === here || (project.format === "scenes" && sceneFolderOf(f.path, project) === here));
    });
    const active = this.app.workspace.getActiveFile();
    return found.find((f) => f === active) ?? found.sort((a, b) => a.path.localeCompare(b.path))[0] ?? null;
  }

  /** A book note that takes its chapters from a Longform project. The project itself is not touched. */
  async createLongformBook(index: TFile): Promise<void> {
    const project = this.longformOf(index);
    if (!project) return;
    const { vault, metadataCache, workspace } = this.app;
    const files = vault.getMarkdownFiles();
    let file = files.find((f) => {
      const fm = metadataCache.getFileCache(f)?.frontmatter;
      const link = fm && isManifestFrontmatter(fm) ? longformLink(fm) : null;
      return link !== null && metadataCache.getFirstLinkpathDest(link, f.path) === index;
    });
    if (!file) {
      const fm = metadataCache.getFileCache(index)?.frontmatter ?? {};
      const title = fmString(fm, "title") ?? project.title ?? index.basename;
      // A note next to the scenes would show up in Longform as a new scene, so it goes in a folder of its own.
      const home = index.parent && !index.parent.isRoot() ? index.parent.path : "";
      const taken = files.some((f) => {
        const p = this.longformOf(f);
        return p?.format === "scenes" && sceneFolderOf(f.path, p) === home;
      });
      const dir = [home, taken ? "Book Studio" : ""].filter(Boolean).join("/");
      if (dir && !vault.getAbstractFileByPath(dir)) await vault.createFolder(dir);
      const base = title.replace(/[\\/:*?"<>|#^[\]]/g, "-").trim() || "Book";
      let path = normalizePath(`${dir}/${base} (book).md`);
      for (let n = 2; vault.getAbstractFileByPath(path); n++) path = normalizePath(`${dir}/${base} (book ${n}).md`);
      file = await vault.create(path, longformBook(index.path, { title, author: fmString(fm, "author") ?? this.settings.author, language: fmString(fm, "language", "lang") ?? "en" }));
      new Notice(t("obs.createdLongform", { path: file.path }));
    }
    await workspace.getLeaf(false).openFile(file);
    const studio = await this.openStudio();
    studio?.scheduleBuild(300, true);
  }

  async createBook(folder: TFolder): Promise<void> {
    const index = this.longformIn(folder);
    if (index) return this.createLongformBook(index);
    const notes = folder.children
      .filter((f): f is TFile => f instanceof TFile && f.extension === "md")
      .filter((f) => !isManifestFrontmatter(this.app.metadataCache.getFileCache(f)?.frontmatter))
      .sort((a, b) => a.basename.localeCompare(b.basename, undefined, { numeric: true }));
    if (!notes.length) {
      new Notice(t("obs.noNotes"));
      return;
    }
    const title = folder.isRoot() ? this.app.vault.getName() : folder.name;
    const dir = folder.isRoot() ? "" : `${folder.path}/`;
    let path = normalizePath(`${dir}${title}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${dir}${title} (book ${n}).md`);
    const file = await this.app.vault.create(path, manifestTemplate(title, this.settings.author, notes.map((n) => n.basename)));
    await this.app.workspace.getLeaf(false).openFile(file);
    new Notice(t("obs.created", { path: file.path }));
    const studio = await this.openStudio();
    studio?.scheduleBuild(300, true);
  }

  hostFor(): StudioHost {
    return {
      kind: "obsidian",
      source: () => this.vaultSource(),
      listBooks: async () => this.listBooks(),
      loadFont: loadBundledFont,
      diagrams: this.diagrams,
      save: (out) => this.saveOutput(out),
      store: this.store,
      hints: {
        get: () => ({ proHints: this.settings.proHints, proHintShown: this.settings.proHintShown }),
        set: (next) => {
          this.settings.proHints = next.proHints;
          this.settings.proHintShown = next.proHintShown;
          this.requestSave();
        },
      },
      ask: (d) => new AskModal(this.app, d).wait(),
      notify: (m) => void new Notice(m),
      openUrl: (url) => void window.open(url),
      openSource: (src) => void this.openSource(src),
      writeNotes: (edits) => this.writeNotes(edits),
      openLicense: () => this.openLicenseSettings(),
      renderEmpty: (box) => {
        const folder = this.app.workspace.getActiveFile()?.parent;
        append(
          box,
          h("h2", { text: t("obs.emptyTitle") }),
          h("p", { text: t("obs.emptyText") }),
        );
        if (folder) append(box, h("button", { cls: "mod-cta", text: t("obs.createFrom", { name: folder.isRoot() ? this.app.vault.getName() : folder.name }), on: { click: () => void this.createBook(folder) } }));
      },
    };
  }
}

class StudioView extends ItemView {
  studio: Studio | null = null;
  ready: Promise<void> = Promise.resolve();

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: BookStudioPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return viewType;
  }

  getDisplayText(): string {
    return viewName;
  }

  override getIcon(): string {
    return "book-open";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("bs-view");
    this.studio = new Studio(this.plugin.hostFor(), this.contentEl, this.plugin.license);
    this.ready = this.studio.refresh();
    await this.ready;
  }

  override async onClose(): Promise<void> {
    this.studio?.dispose();
    this.studio = null;
  }
}

class AskModal extends Modal {
  private result: "ok" | "cancel" | "extra" = "cancel";
  private done: (r: "ok" | "cancel" | "extra") => void = () => {};

  constructor(
    app: App,
    private dialog: Dialog,
  ) {
    super(app);
  }

  wait(): Promise<"ok" | "cancel" | "extra"> {
    return new Promise((resolve) => {
      this.done = resolve;
      this.open();
    });
  }

  override onOpen(): void {
    const d = this.dialog;
    this.titleEl.setText(d.title);
    for (const p of d.message.split("\n\n")) this.contentEl.createEl("p", { text: p, cls: "bs-dialog-text" });
    const row = new Setting(this.contentEl);
    row.addButton((b) => b.setButtonText(d.cancel ?? t("obs.cancel")).onClick(() => this.finish("cancel")));
    if (d.extra) row.addButton((b) => b.setButtonText(d.extra!).onClick(() => this.finish("extra")));
    row.addButton((b) => b.setButtonText(d.ok).setCta().onClick(() => this.finish("ok")));
  }

  private finish(r: "ok" | "cancel" | "extra"): void {
    this.result = r;
    this.close();
  }

  override onClose(): void {
    this.contentEl.empty();
    this.done(this.result);
  }
}

/** The licence call on Obsidian's requestUrl: no CORS, and an error status comes back as a status. */
const post: Post = async ({ url, contentType, body }) => {
  const res = await requestUrl({ url, method: "POST", contentType, body, throw: false });
  let json: unknown = null;
  try {
    json = res.json;
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

/** License controls, shared by the settings tab and the modal the studio opens. */
function licenseSettings(containerEl: HTMLElement, plugin: BookStudioPlugin, redraw: () => void): void {
  const license = plugin.license;
  new Setting(containerEl).setName("Book Studio Pro").setHeading();
  new Setting(containerEl).setName(t("obs.lic.status")).setDesc(license.previewPro ? t("obs.lic.preview") : license.describe());

  if (license.key) {
    new Setting(containerEl)
      .setName(t("obs.lic.removeName"))
      .setDesc(t("obs.lic.removeDesc"))
      .addButton((b) =>
        b.setButtonText(t("obs.lic.remove")).onClick(() => {
          license.remove(post);
          redraw();
        }),
      );
  } else {
    let key = "";
    const error = createDiv({ cls: "bs-setting-error" });
    const activate = (text: string) => {
      error.setText("");
      license
        .activate(text, post)
        .then(() => {
          new Notice(t("obs.lic.active"));
          redraw();
        })
        .catch((e: unknown) => error.setText(e instanceof LicenseError ? e.message : t("obs.lic.failed")));
    };
    const setting = new Setting(containerEl)
      .setName(t("obs.lic.key"))
      .setDesc(t("obs.lic.keyDesc"))
      .addText((field) => field.setPlaceholder(t("obs.lic.placeholder")).onChange((v) => (key = v)))
      .addButton((b) => b.setButtonText(t("obs.lic.activate")).setCta().onClick(() => activate(key)))
      .addButton((b) => b.setButtonText(t("obs.lic.import")).onClick(() => pickLicenseFile(activate)));
    setting.descEl.appendChild(error);
  }

  new Setting(containerEl)
    .setName(t("obs.lic.get"))
    .setDesc(t("obs.lic.once", { features: Object.keys(PRO_FEATURES).map((f) => t(`obs.feature.${f as PaidFeature}`)).join(" · ") }))
    .addButton((b) => b.setButtonText(t("obs.lic.get")).onClick(() => window.open(SALES_PAGE)));

  if (PRO_PREVIEW) {
    new Setting(containerEl)
      .setName(t("obs.lic.previewName"))
      .setDesc(t("obs.lic.previewDesc"))
      .addToggle((t) =>
        t.setValue(license.previewPro).onChange((v) => {
          license.previewPro = v;
          redraw();
        }),
      );
  }

  containerEl.createEl("p", { cls: "setting-item-description", text: t("obs.lic.footnote") });
}

/** The Pro catalog screen in a window; the free edition never opens it. */
class CatalogModal extends Modal {
  private dispose: Disposer | null = null;
  constructor(
    app: App,
    private plugin: BookStudioPlugin,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.dispose = mountCatalogPanel(this.contentEl, { studio: this.plugin.hostFor(), close: () => this.close(), plan: () => this.plugin.license.plan() });
  }

  override onClose(): void {
    this.dispose?.();
    this.contentEl.empty();
  }
}

class LicenseModal extends Modal {
  constructor(
    app: App,
    private plugin: BookStudioPlugin,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.draw();
  }

  private draw(): void {
    this.contentEl.empty();
    licenseSettings(this.contentEl, this.plugin, () => this.draw());
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

/** Built on each use, so it follows the language chosen when the plugin loaded. */
const text = () => ({
  exportFolder: { name: t("obs.set.folder"), desc: t("obs.set.folderDesc") },
  author: { name: t("obs.set.author"), desc: t("obs.set.authorDesc") },
  proHints: { name: t("obs.set.tips"), desc: t("obs.set.tipsDesc") },
});

class BookStudioSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: BookStudioPlugin,
  ) {
    super(app, plugin);
  }

  /**
   * Obsidian 1.13 and later render these itself and index them for the settings
   * search; older versions call `display()`. The Pro build's license controls
   * aren't declarative, so it keeps `display()` everywhere.
   */
  override getSettingDefinitions(): SettingDefinitionItem[] {
    if (!FREE_EDITION) return [];
    const TEXT = text();
    return [
      { name: TEXT.exportFolder.name, desc: TEXT.exportFolder.desc, control: { type: "text", key: "exportFolder", placeholder: DEFAULT_SETTINGS.exportFolder, defaultValue: DEFAULT_SETTINGS.exportFolder } },
      { name: TEXT.author.name, desc: TEXT.author.desc, control: { type: "text", key: "author", defaultValue: "" } },
      { name: TEXT.proHints.name, desc: TEXT.proHints.desc, control: { type: "toggle", key: "proHints", defaultValue: true } },
    ];
  }

  override getControlValue(key: string): unknown {
    return key === "exportFolder" ? this.plugin.settings.exportFolder : key === "author" ? this.plugin.settings.author : key === "proHints" ? this.plugin.settings.proHints : undefined;
  }

  override setControlValue(key: string, value: unknown): void {
    const v = typeof value === "string" ? value.trim() : "";
    if (key === "exportFolder") this.plugin.settings.exportFolder = v || DEFAULT_SETTINGS.exportFolder;
    else if (key === "author") this.plugin.settings.author = v;
    else if (key === "proHints") this.plugin.settings.proHints = value !== false;
    else return;
    this.plugin.requestSave();
  }

  /** The pre-1.13 rendering, and the Pro build's on every version. */
  override display(): void {
    this.render();
  }

  private render(): void {
    const { containerEl } = this;
    const TEXT = text();
    containerEl.empty();
    new Setting(containerEl)
      .setName(TEXT.exportFolder.name)
      .setDesc(TEXT.exportFolder.desc)
      .addText((t) => t.setPlaceholder(DEFAULT_SETTINGS.exportFolder).setValue(this.plugin.settings.exportFolder).onChange((v) => this.setControlValue("exportFolder", v)));
    new Setting(containerEl)
      .setName(TEXT.author.name)
      .setDesc(TEXT.author.desc)
      .addText((t) => t.setValue(this.plugin.settings.author).onChange((v) => this.setControlValue("author", v)));
    // The tips are only in the free edition; the full edition has nothing to point to.
    if (FREE_EDITION) {
      new Setting(containerEl)
        .setName(TEXT.proHints.name)
        .setDesc(TEXT.proHints.desc)
        .addToggle((t) => t.setValue(this.plugin.settings.proHints).onChange((v) => this.setControlValue("proHints", v)));
    }
    if (!FREE_EDITION) licenseSettings(containerEl, this.plugin, () => this.render());
  }
}
