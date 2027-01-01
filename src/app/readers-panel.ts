// The Readers tab: make the copy that beta readers comment on, and read what they send back, each comment beside its
// sentence in the book as it is now. Nothing goes through a server: the copy and the comments are files that people
// send each other. One reader per book is free; several together are Pro (readers-many.ts).

import { bookSlug } from "../engine/epub";
import { hasFeature, type Plan } from "../engine/entitlements";
import type { ImageAsset } from "../engine/model";
import { checksum, clean, readReaderFile, type ReaderComment, type ReaderFile } from "../readers/comments";
import { asData, buildCopy, chapterTitle, sentencesOfBook, type Sentence } from "../readers/copy";
import { placeComments } from "../readers/place";
import { readerWords, sending } from "../readers/text";
import { append, clear, h, select } from "./dom";
import type { StudioHost } from "./host";
import type { Built } from "./pipeline";
import { claimTip, drawTip, tipOnScreen } from "./pro-tip";
import { ManyReaders, type PlacedBy } from "./readers-many";
import { getLocale, t, tn } from "./ui-i18n";

export interface ReadersContext {
  host: StudioHost;
  built(): Built | null;
  plan(): Plan;
  /** A stable name for the open book, to keep its readers under. */
  bookKey(): string | null;
  write(message: string, make: () => Promise<{ name: string; mime: string; data: Uint8Array | string }>): Promise<void>;
}

/** What is kept for each book. */
interface Kept {
  /** Travels in every copy and comes back in every reader's file. */
  id: string;
  /** Ids of earlier copies of this book, whose comments are taken without asking. */
  also?: string[];
  note?: string;
  questions?: string;
  /** False when the author left "Made with Book Studio" out of the copies. */
  credit?: boolean;
  last?: number;
  readers: ReaderFile[];
  /** Comments the author has dealt with. */
  done: string[];
  hideDone?: boolean;
}

const newId = (): string => Array.from(window.crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, "0")).join("");
/** Goes with what the comment says: a reader who rewrites one after it was ticked is heard again. */
const doneKey = (r: ReaderFile, c: ReaderComment): string => `${r.reader.id}|${r.copy}|${c.sid}|${checksum(new TextEncoder().encode(`${c.tag ?? ""}|${c.text}`))}`;
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pictures wider than this only make the file heavier: a reader looks at them on a screen. */
const PICTURE_MAX = 1200;

export class ReadersPanel {
  private many = new ManyReaders();
  private sentences: Sentence[] = [];
  private sentencesFor: Built | null = null;
  private active = false;
  private stale = true;
  /** The message to send with the copy, once one was made in this session, and the book everything drawn is about. */
  private message = "";
  private drawnFor: string | null = null;
  private comments = h("div", { cls: "bs-rd-comments" });
  private list: HTMLElement | null = null;
  private tip = false;

  constructor(
    private panel: HTMLElement,
    private ctx: ReadersContext,
  ) {}

  /** The book was rebuilt. Finding every comment again takes a moment in a long book, so only while the tab shows. */
  render(): void {
    this.stale = true;
    // Never take the box from under someone's hands: the comments move, the form stays.
    if (this.active) this.draw();
  }

  show(active: boolean): void {
    this.active = active;
    if (active && this.stale) this.draw();
  }

  private store(): Kept | null {
    const key = this.ctx.bookKey();
    if (!key) return null;
    const raw = this.ctx.host.store.get<Partial<Kept>>(`readers:${key}`);
    return { ...raw, id: raw?.id ?? "", readers: (raw?.readers ?? []).map(clean).filter((r): r is ReaderFile => !!r), done: raw?.done ?? [] };
  }

  private keep(change: Partial<Kept>): void {
    const key = this.ctx.bookKey();
    const now = this.store();
    if (key && now) this.ctx.host.store.set(`readers:${key}`, { ...now, id: now.id || newId(), ...change });
  }

  private draw(): void {
    const built = this.ctx.built();
    const kept = this.store();
    if (!built || !kept) return clear(this.panel);
    this.stale = false;
    const same = this.drawnFor === this.ctx.bookKey();
    if (!same) this.message = "";
    this.drawnFor = this.ctx.bookKey();
    const typing = same && this.panel.contains(this.panel.ownerDocument.activeElement) && !!this.panel.querySelector(".bs-rd-form :focus, .bs-rd-paste :focus");
    if (typing && this.list) return this.drawComments();
    clear(this.panel);
    this.list = h("div");
    append(this.panel, this.sendSection(built, kept), this.backSection(kept), this.list, this.comments);
    this.drawComments();
  }

  // ── Sending the book ──

  private sendSection(built: Built, kept: Kept): HTMLElement {
    const { chapters, meta } = built.book;
    const note = h("textarea", { attr: { rows: 3, placeholder: t("rd.notePlaceholder") }, on: { change: () => this.keep({ note: note.value }) } });
    note.value = kept.note ?? "";
    const questions = h("textarea", { attr: { rows: 3, placeholder: t("rd.questionsPlaceholder") }, on: { change: () => this.keep({ questions: questions.value }) } });
    questions.value = kept.questions ?? "";
    const last = select(
      [{ value: "", label: t("rd.whole") }, ...chapters.slice(0, -1).map((c, i) => ({ value: String(i), label: t("rd.upTo", { chapter: chapterTitle(c, meta.language) }) }))],
      kept.last !== undefined && kept.last < chapters.length - 1 ? String(kept.last) : "",
      { on: { change: () => this.keep({ last: last.value ? Number(last.value) : undefined }) } },
    );
    const credit = h("input", { attr: { type: "checkbox", checked: kept.credit !== false }, on: { change: () => this.keep({ credit: credit.checked }) } });
    const done = h("div");
    const showMessage = () => {
      clear(done);
      if (!this.message) return;
      const text = h("textarea", { cls: "bs-rd-message", attr: { rows: 9, readonly: true } });
      text.value = this.message;
      const copy = h("button", {
        text: t("rd.copyMessage"),
        on: {
          click: () => {
            window.navigator.clipboard.writeText(this.message).then(
              () => this.ctx.host.notify(t("rd.messageCopied")),
              () => text.select(),
            );
          },
        },
      });
      append(done, h("label", { cls: "bs-rd-label" }, h("span", { text: t("rd.message") }), text), h("div", { cls: "bs-bar" }, copy));
    };
    showMessage();
    const make = h("button", {
      cls: "mod-cta",
      text: t("rd.make"),
      on: {
        click: () => {
          this.keep({ note: note.value, questions: questions.value, last: last.value ? Number(last.value) : undefined, credit: credit.checked });
          void this.makeCopy(built).then(showMessage);
        },
      },
    });
    return h(
      "details",
      { cls: "bs-section bs-rd-form", attr: { open: kept.readers.length === 0 } },
      h("summary", null, h("h3", { text: t("rd.sendTitle") })),
      h("p", { text: t("rd.sendIntro") }),
      h("label", { cls: "bs-rd-label" }, h("span", { text: t("rd.note") }), note),
      h("label", { cls: "bs-rd-label" }, h("span", { text: t("rd.questions") }), questions),
      h("label", { cls: "bs-check" }, credit, t("rd.credit")),
      h("div", { cls: "bs-bar" }, h("label", { cls: "bs-field" }, h("span", { text: t("rd.include") }), last), make),
      done,
    );
  }

  private async makeCopy(built: Built): Promise<void> {
    const kept = this.store();
    if (!kept) return;
    const { book } = built;
    const { words, lang } = readerWords(book.meta.language);
    const page = typeof __READER_PAGE__ === "string" && __READER_PAGE__ ? __READER_PAGE__ : new URL("read/", window.location.href.split(/[?#]/)[0]).href;
    await this.ctx.write(t("rd.making"), async () => {
      const data = await buildCopy(book, {
        book: kept.id,
        copy: newId(),
        note: kept.note ?? "",
        questions: (kept.questions ?? "").split("\n").map((q) => q.trim()).filter(Boolean),
        last: kept.last,
        credit: kept.credit !== false,
        page,
        words,
        wordsLang: lang,
        client: __READER_CLIENT__,
        picture: (image) => smaller(image, () => h("canvas")),
      });
      const { file, message } = sending(lang);
      this.message = message.split("{title}").join(book.meta.title).split("{page}").join(page);
      return { name: `${bookSlug(book)}-${file}.html`, mime: "text/html", data };
    });
  }

  // ── What came back ──

  private backSection(kept: Kept): HTMLElement {
    const file = h("input", { cls: "bs-rd-file", attr: { type: "file", accept: ".txt,text/plain", multiple: true, tabindex: -1, "aria-hidden": true } });
    file.addEventListener("change", () => {
      const files = Array.from(file.files ?? []);
      // Emptied at once, so the same file can be picked again.
      file.value = "";
      void (async () => {
        const added: string[] = [];
        for (const f of files) added.push(await this.add(await f.text(), f.name));
        this.tell(added);
      })();
    });
    const pasted = h("textarea", { attr: { rows: 4, "aria-label": t("rd.paste") } });
    return h(
      "section",
      { cls: "bs-section" },
      h("h3", { text: t("rd.backTitle") }),
      kept.readers.length ? null : h("p", { text: t("rd.backIntro") }),
      h("div", { cls: "bs-bar" }, h("button", { cls: kept.readers.length ? "" : "mod-cta", text: t("rd.add"), on: { click: () => file.click() } }), file),
      h(
        "details",
        { cls: "bs-rd-paste" },
        h("summary", { text: t("rd.paste") }),
        pasted,
        h("div", { cls: "bs-bar" }, h("button", { text: t("rd.pasteAdd"), on: { click: () => void this.add(pasted.value, "").then((added) => { if (added) pasted.value = ""; this.tell([added]); }) } })),
      ),
    );
  }

  /** One notice for all the files, so ten readers do not cover a phone's screen. */
  private tell(added: string[]): void {
    const all = added.filter(Boolean);
    if (all.length) this.ctx.host.notify(all.join(" "));
  }

  /** Take in one reader's file. Resolves to what to tell the author, "" when it was not added. */
  private async add(text: string, name: string): Promise<string> {
    const { host } = this.ctx;
    const built = this.ctx.built();
    let kept = this.store();
    if (!built || !kept) return "";
    const refuse = async (message: string) => {
      await host.ask({ title: name || t("rd.nothing"), message, ok: t("gate.ok") });
      return "";
    };
    const read = readReaderFile(text);
    if (!read.ok) return refuse(t(`rd.bad.${read.why}`));
    const { file } = read;
    if (!file.comments.length && !file.answers.length) return refuse(t("rd.bad.empty", { name: file.reader.name }));
    // Another id with the same title is this book too: it was opened on another device, or its settings were lost.
    if (file.book !== kept.id && !kept.also?.includes(file.book) && !sameName(file.title, built.book.meta.title)) {
      const answer = await host.ask({ title: t("rd.otherTitle"), message: t("rd.otherMessage", { name: file.reader.name, title: file.title, open: built.book.meta.title }), ok: t("rd.addAnyway"), cancel: t("export.cancel") });
      if (answer !== "ok") return "";
    }
    // The same person sending again replaces what they sent before; an older file never replaces a newer one.
    const sharing = `${file.reader.id}~${file.reader.name.toLowerCase()}`.slice(0, 80);
    let old = kept.readers.find((r) => r.reader.id === sharing || (r.reader.id === file.reader.id && sameName(r.reader.name, file.reader.name)));
    if (old) file.reader.id = old.reader.id;
    // Two people in one home may read on the same tablet, which has one id for both.
    const device = old ? undefined : kept.readers.find((r) => r.reader.id === file.reader.id);
    if (device) {
      const answer = await host.ask({ title: t("rd.twinTitle", { name: file.reader.name }), message: t("rd.deviceMessage", { name: file.reader.name, now: device.reader.name }), ok: t("rd.twinOther"), extra: t("rd.twinSame"), cancel: t("export.cancel") });
      if (answer === "cancel") return "";
      if (answer === "extra") old = device;
      else file.reader.id = sharing;
    }
    if (old && old.at > file.at) {
      const answer = await host.ask({ title: t("rd.olderTitle"), message: t("rd.olderMessage", { name: file.reader.name }), ok: t("rd.replace"), cancel: t("export.cancel") });
      if (answer !== "ok") return "";
    }
    if (!old && !device) {
      const twin = kept.readers.find((r) => sameName(r.reader.name, file.reader.name));
      if (twin) {
        const answer = await host.ask({ title: t("rd.twinTitle", { name: file.reader.name }), message: t("rd.twinMessage", { name: file.reader.name }), ok: t("rd.twinSame"), extra: t("rd.twinOther"), cancel: t("export.cancel") });
        if (answer === "cancel") return "";
        if (answer === "ok") old = twin;
      }
    }
    if (!old && kept.readers.length && !hasFeature(this.ctx.plan(), "readers")) {
      const now = kept.readers.map((r) => r.reader.name).join(", ");
      this.tip = true;
      const answer = await host.ask({ title: t("rd.oneTitle"), message: t("rd.oneMessage", { name: file.reader.name, now }), ok: t("rd.replace"), cancel: t("rd.oneKeep", { now }) });
      if (answer !== "ok") {
        this.drawComments();
        return "";
      }
      kept.readers = [];
    }
    // A person who sends again keeps the ticks: their id may be new, the sentence is the same.
    const done = old && old.reader.id !== file.reader.id ? kept.done.map((d) => d.replace(`${old.reader.id}|`, `${file.reader.id}|`)) : kept.done;
    this.keep({ readers: [...kept.readers.filter((r) => r !== old), file], done });
    this.panel.querySelector(".bs-rd-form")?.removeAttribute("open");
    this.drawComments();
    return tn("rd.added", file.comments.length, { name: file.reader.name });
  }

  private place(built: Built, readers: ReaderFile[]): PlacedBy[] {
    if (this.sentencesFor !== built) {
      this.sentences = sentencesOfBook(built.book);
      this.sentencesFor = built;
    }
    const order = new Map(this.sentences.map((s, i) => [s, i]));
    return readers
      .flatMap((reader) => placeComments(this.sentences, reader.comments).map((p): PlacedBy => ({ ...p, reader })))
      .sort((a, b) => (a.at ? order.get(a.at)! : Infinity) - (b.at ? order.get(b.at)! : Infinity));
  }

  private drawComments(): void {
    const built = this.ctx.built();
    const kept = this.store();
    if (!built || !kept || !this.list) return;
    clear(this.list);
    clear(this.comments);
    const { readers } = kept;
    if (!readers.length) return;
    const placed = this.place(built, readers);

    append(this.list, h("ul", { cls: "bs-rd-readers" }, ...readers.map((r) => this.readerRow(r))));
    if (this.tip && this.ctx.host.hints && !tipOnScreen(this.panel.ownerDocument) && claimTip(this.ctx.host.hints, "bs-readers")) drawTip(this.list, this.ctx.host.hints, "bs-readers", (url) => this.ctx.host.openUrl(url));
    this.tip = false;
    const overview = this.many.draw({
      host: this.ctx.host,
      title: built.book.meta.title,
      slug: bookSlug(built.book),
      paid: hasFeature(this.ctx.plan(), "readers"),
      readers,
      placed,
      done: (p) => kept.done.includes(doneKey(p.reader, p.comment)),
      change: () => this.drawComments(),
      save: (file) => this.ctx.write(t("rd.writing"), () => Promise.resolve(file)),
    });
    append(this.list, overview);

    const answers = readers.flatMap((r) => r.answers.map((a) => ({ ...a, name: r.reader.name })));
    if (answers.length) {
      const byQuestion = new Map<string, { a: string; name: string }[]>();
      for (const a of answers) byQuestion.set(a.q, [...(byQuestion.get(a.q) ?? []), a]);
      append(this.comments, h("h4", { text: t("rd.answers") }), ...[...byQuestion].map(([q, all]) => h("div", { cls: "bs-rd-answer" }, h("p", { cls: "bs-rd-q", text: q }), ...all.map((a) => h("p", null, readers.length > 1 && h("strong", { text: `${a.name}: ` }), a.a)))));
    }

    if (!placed.length) return;
    const open = placed.filter((p) => !kept.done.includes(doneKey(p.reader, p.comment)));
    const hide = h("input", { attr: { type: "checkbox", checked: !!kept.hideDone }, on: { change: () => { this.keep({ hideDone: hide.checked }); this.drawComments(); } } });
    append(this.comments, h("div", { cls: "bs-rd-tools" }, h("span", { text: open.length ? tn("rd.open", open.length) : t("rd.allDone") }), h("label", { cls: "bs-check" }, hide, t("rd.hideDone"))));

    const shown = (kept.hideDone ? open : placed).filter((p) => this.many.shows(p));
    const blocks = new Map<string, Sentence[]>();
    for (const s of this.sentences) blocks.set(blockKey(s), [...(blocks.get(blockKey(s)) ?? []), s]);
    let chapter = "";
    for (let i = 0; i < shown.length; ) {
      // Everything said about one paragraph goes together, under the paragraph.
      const at = shown[i].at;
      let j = i + 1;
      while (j < shown.length && at && shown[j].at && blockKey(shown[j].at!) === blockKey(at)) j++;
      const group = shown.slice(i, j);
      i = j;
      const title = at?.chapter ?? t("rd.lost");
      if (title !== chapter) append(this.comments, h("h4", { text: (chapter = title) }));
      append(this.comments, this.passage(at ? blocks.get(blockKey(at))! : [], group, kept, readers.length > 1));
    }
  }

  private readerRow(r: ReaderFile): HTMLElement {
    const facts = [tn("rd.count", r.comments.length)];
    if (r.chapters.length) facts.push(t("rd.reached", { n: r.reached.length, total: r.chapters.length }));
    if (r.at) facts.push(new Date(r.at).toLocaleDateString(getLocale(), { day: "numeric", month: "short" }));
    return h(
      "li",
      null,
      h("strong", { text: r.reader.name }),
      h("span", { text: facts.join(" · ") }),
      h("button", {
        cls: "bs-link",
        text: t("rd.remove"),
        attr: { "aria-label": `${t("rd.remove")}: ${r.reader.name}` },
        on: {
          click: () => {
            void this.ctx.host.ask({ title: t("rd.removeTitle", { name: r.reader.name }), message: t("rd.removeMessage"), ok: t("rd.remove"), cancel: t("export.cancel") }).then((a) => {
              if (a !== "ok") return;
              const kept = this.store();
              this.keep({ readers: kept?.readers.filter((o) => o.reader.id !== r.reader.id) ?? [], done: kept?.done.filter((d) => !d.startsWith(`${r.reader.id}|`)) ?? [] });
              this.draw();
            });
          },
        },
      }),
    );
  }

  /** A paragraph of the book with the sentences readers spoke about marked, and their comments under it. */
  private passage(block: Sentence[], group: PlacedBy[], kept: Kept, names: boolean): HTMLElement {
    const marked = new Set(group.filter((p) => p.how !== "gone").map((p) => p.at));
    const text = h("p", { cls: "bs-rd-text" });
    const first = block.findIndex((s) => marked.has(s));
    const last = block.length - 1 - [...block].reverse().findIndex((s) => marked.has(s));
    if (marked.size) {
      // Two sentences either side are enough to know where it is.
      const from = Math.max(0, first - 2);
      const to = Math.min(block.length, last + 3);
      if (from > 0) append(text, "… ");
      for (const s of block.slice(from, to)) append(text, marked.has(s) ? h("mark", { text: s.text }) : s.text, " ");
      if (to < block.length) append(text, "…");
    }
    const box = h("article", { cls: "bs-rd-passage" }, marked.size ? text : null);
    const src = block.find((s) => marked.has(s))?.src;
    for (const p of group) {
      const key = doneKey(p.reader, p.comment);
      const isDone = kept.done.includes(key);
      const tick = h("input", { attr: { type: "checkbox", checked: isDone } });
      const said = h(
        "div",
        { cls: ["bs-rd-said", isDone && "is-done", p.comment.tag && `is-${p.comment.tag}`] },
        h("p", { cls: "bs-rd-who" }, p.comment.tag && h("strong", { text: t(`rd.tag.${p.comment.tag}`) }), names && h("span", { text: p.reader.reader.name })),
        marked.size > 1 && p.how !== "gone" && h("p", { cls: "bs-rd-was", text: `“${p.at!.text}”` }),
        p.how !== "same" && h("p", { cls: "bs-rd-was" }, h("em", { text: t(p.how === "edited" ? "rd.edited" : "rd.gone") }), ` “${p.comment.quote}”`),
        p.comment.text && h("p", { text: p.comment.text }),
        h("label", { cls: "bs-check" }, tick, t("rd.done")),
      );
      tick.addEventListener("change", () => {
        const now = this.store()?.done ?? [];
        // What is on screen is not drawn again, so it is told too.
        kept.done = tick.checked ? [...now, key] : now.filter((d) => d !== key);
        this.keep({ done: kept.done });
        said.classList.toggle("is-done", tick.checked);
        this.count();
      });
      append(box, said);
    }
    if (src && this.ctx.host.openSource) append(box, h("button", { cls: "bs-link", text: t("rd.goTo"), on: { click: () => this.ctx.host.openSource?.(src) } }));
    return box;
  }

  /** The number still open, without drawing the list again under the person's finger. */
  private count(): void {
    const kept = this.store();
    const label = this.comments.querySelector(".bs-rd-tools > span");
    if (!kept || !label) return;
    const open = kept.readers.flatMap((r) => r.comments.map((c) => doneKey(r, c))).filter((k) => !kept.done.includes(k)).length;
    label.textContent = open ? tn("rd.open", open) : t("rd.allDone");
  }
}

const blockKey = (s: Sentence): string => `${s.sid.split(".")[0]}|${s.block}`;

/** The picture as data, redrawn smaller when it is large. */
async function smaller(image: ImageAsset, make: () => HTMLCanvasElement): Promise<string> {
  const scale = PICTURE_MAX / Math.max(image.width, image.height);
  if (scale >= 1 && image.bytes.length < 400_000) return asData(image);
  try {
    const bitmap = await window.createImageBitmap(new Blob([image.bytes as BlobPart], { type: image.mime }));
    const canvas = make();
    canvas.width = Math.round(bitmap.width * Math.min(1, scale));
    canvas.height = Math.round(bitmap.height * Math.min(1, scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const url = canvas.toDataURL(image.alpha ? "image/png" : "image/jpeg", 0.82);
    canvas.width = 0;
    // A drawing with few colours can come out heavier than it went in.
    return url.length < image.bytes.length * 1.33 ? url : asData(image);
  } catch {
    return asData(image);
  }
}
