// The program of the readers' copy: tap a sentence, write a comment, send them all in one small file. It runs inside
// the copy itself (embed.ts) and on the page that opens a copy on a phone (page.ts). It makes no request at all.

import { CREDIT_URL, type CopyData } from "../../readers/copy";
import { AROUND_MAX, QUOTE_MAX, TAGS, writeReaderFile, type ReaderComment, type ReaderFile, type Tag } from "../../readers/comments";

interface Kept {
  comments: Record<string, { tag?: Tag; text: string }>;
  answers: Record<string, string>;
  reached: number[];
  /** The sentence at the top of the screen, to open the book there again. */
  at?: string;
}
interface Look {
  size: number;
  night?: boolean;
}

type Attrs = Record<string, string | EventListener | boolean | undefined>;

/** A small element builder; text always goes in as text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") e.addEventListener(k, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

export const fill = (s: string, v: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (all, k: string) => v[k] ?? all);

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, "0")).join("");

/** localStorage where the browser allows it: a file opened from another app may not have it. */
export const storage = {
  works: (() => {
    try {
      localStorage.setItem("bsr:test", "1");
      localStorage.removeItem("bsr:test");
      return true;
    } catch {
      return false;
    }
  })(),
  get<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(`bsr:${key}`) ?? "null") as T | null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(`bsr:${key}`, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(`bsr:${key}`);
    } catch {
      // Nothing was kept.
    }
  },
};

export const looks = (): Look => ({ size: 100, ...(storage.get<Partial<Look>>("look") ?? {}) });

export function applyLook(look: Look): void {
  const root = document.documentElement;
  root.style.setProperty("--size", `${look.size}%`);
  if (look.night === undefined) delete root.dataset.night;
  else root.dataset.night = String(look.night);
}

const isPhone = () => matchMedia("(pointer: coarse)").matches;

export function startReader(book: HTMLElement, data: CopyData, extra: { back?: () => void } = {}): void {
  const w = data.words;
  const author = data.author || "…";
  const say = (s: string, v: Record<string, string> = {}) => fill(s, { author, title: data.title, page: data.page, ...v });
  const key = `copy:${data.copy}`;
  const kept: Kept = { comments: {}, answers: {}, reached: [], ...(storage.get<Partial<Kept>>(key) ?? {}) };
  const me = storage.get<{ id: string; name: string }>("me") ?? { id: newId(), name: "" };
  storage.set("me", me);
  let warned = false;
  const spans = Array.from(book.querySelectorAll<HTMLElement>(".s"));
  const order = new Map(spans.map((s, i) => [s, i]));
  const sidOf = (s: HTMLElement) => s.id.slice(1);
  const textOf = (s: HTMLElement | undefined): string => {
    if (!s) return "";
    const copy = s.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("sup").forEach((n) => n.remove());
    copy.querySelectorAll("br").forEach((n) => n.replaceWith(" "));
    const img = copy.querySelector("img");
    return (img ? (s.closest("figure")?.querySelector("figcaption")?.textContent ?? img.alt) || "▢" : (copy.textContent ?? "")).replace(/\s+/g, " ").trim();
  };

  // ── Around the book ──
  const count = el("span", { class: "count" });
  const sendButton = el("button", { type: "button", class: "main", click: () => openSend() }, w.send, count);
  const jump = el("select", { "aria-label": w.chapters, change: () => { document.getElementById(jump.value)?.scrollIntoView(); } }, el("option", { value: "" }, w.go), ...data.chapters.map((c) => el("option", { value: `c${c.index}` }, c.title)));
  const look = looks();
  const relook = (change: Partial<Look>) => {
    Object.assign(look, change);
    applyLook(look);
    storage.set("look", look);
    layout();
  };
  applyLook(look);
  const night = el("input", { type: "checkbox", change: () => relook({ night: night.checked }) });
  night.checked = look.night ?? matchMedia("(prefers-color-scheme: dark)").matches;
  const aa = el(
    "details",
    { class: "aa" },
    el("summary", { "aria-label": w.look }, el("span", { "aria-hidden": "true" }, "Aa")),
    el(
      "div",
      {},
      el("button", { type: "button", "aria-label": `A−: ${w.smaller}`, click: () => relook({ size: Math.max(80, look.size - 10) }) }, "A−"),
      el("button", { type: "button", "aria-label": `A+: ${w.larger}`, click: () => relook({ size: Math.min(180, look.size + 10) }) }, "A+"),
      el("label", {}, night, w.night),
    ),
  );
  const progress = el("div", { class: "progress", "aria-hidden": "true" });
  const bar = el("header", { class: "bar" }, extra.back ? el("button", { type: "button", class: "quiet back", "aria-label": w.back, title: w.back, click: extra.back }, el("span", { "aria-hidden": "true" }, "‹")) : null, jump, el("span", { class: "gap" }), aa, sendButton, progress);
  const hint = el("p", { class: "hint" }, w.hint, el("span", { class: "keys" }, ` ${w.hintKeys}`));
  (book.querySelector(".letter") ?? book.querySelector(".front"))?.after(hint);
  if (!storage.works) hint.after(el("p", { class: "hint warn" }, say(w.notKept)));
  document.body.classList.add("reading");
  document.body.prepend(bar);

  // ── Comments ──
  const margin = el("div", { class: "margin" });
  book.append(margin);
  const wide = matchMedia("(min-width: 70em)");
  const cards = new Map<string, HTMLElement>();
  let sheet: HTMLFormElement | null = null;
  let openSpan: HTMLElement | null = null;
  /** The open comment as it was before this visit, for Cancel. */
  let before: Kept["comments"][string] | undefined;

  const save = () => {
    if (!storage.set(key, kept) && storage.works && !warned) {
      warned = true;
      hint.after(el("p", { class: "hint warn" }, say(w.notKept)));
    }
    refreshCount();
  };
  const total = () => Object.keys(kept.comments).length + Object.values(kept.answers).filter((a) => a.trim()).length;
  const refreshCount = () => {
    count.textContent = total() ? String(total()) : "";
  };

  const mark = (span: HTMLElement) => {
    const sid = sidOf(span);
    const c = kept.comments[sid];
    span.classList.toggle("has", !!c);
    if (c?.tag) span.dataset.tag = c.tag;
    else delete span.dataset.tag;
    cards.get(sid)?.remove();
    cards.delete(sid);
    if (!c) return;
    const card = el("button", { type: "button", class: "card", click: () => open(span) }, c.tag ? el("strong", { "data-tag": c.tag }, w[c.tag]) : null, c.text ? el("span", {}, c.text) : null);
    cards.set(sid, card);
    margin.append(card);
  };

  /** On a wide screen each comment sits beside its sentence; one that would cover the one above moves down. */
  const layout = () => {
    if (!wide.matches) return;
    const top0 = margin.getBoundingClientRect().top;
    const items = [...cards].map(([sid, card]) => ({ span: document.getElementById(`s${sid}`), box: card })).filter((i) => !(sheet && i.span === openSpan));
    if (sheet && openSpan) items.push({ span: openSpan, box: sheet });
    const placed = items.flatMap((i) => (i.span ? [{ box: i.box, top: i.span.getClientRects()[0].top - top0, height: i.box.offsetHeight }] : [])).sort((a, b) => a.top - b.top);
    // The open one stays right beside its sentence: those above it move up to make room.
    const fixed = placed.findIndex((p) => p.box === sheet);
    for (let i = fixed - 1; i >= 0; i--) placed[i].top = Math.min(placed[i].top, placed[i + 1].top - placed[i].height - 8);
    let floor = -Infinity;
    placed.forEach((p, i) => {
      if (i > fixed || fixed < 0) p.top = Math.max(p.top, floor);
      floor = p.top + p.height + 8;
      p.box.style.top = `${p.top}px`;
    });
  };

  const close = (refocus = true) => {
    if (!sheet) return;
    sheet.remove();
    sheet = null;
    const s = openSpan;
    openSpan = null;
    s?.classList.remove("open");
    if (s) cards.get(sidOf(s))?.removeAttribute("hidden");
    document.body.classList.remove("writing");
    if (refocus) s?.focus({ preventScroll: true });
    layout();
  };

  const open = (span: HTMLElement) => {
    if (openSpan === span) return;
    commit();
    close(false);
    const sid = sidOf(span);
    const c = kept.comments[sid];
    openSpan = span;
    before = c;
    span.classList.add("open");
    rove(span);
    const area = el("textarea", { rows: "3", placeholder: w.placeholder, "aria-label": w.comment });
    area.value = c?.text ?? "";
    const tags = TAGS.map((t) => {
      const b: HTMLButtonElement = el("button", { type: "button", "data-tag": t, "aria-pressed": String(c?.tag === t), click: () => { tags.forEach((o) => o.setAttribute("aria-pressed", String(o === b && b.getAttribute("aria-pressed") !== "true"))); draft(); } }, w[t]);
      return b;
    });
    const form = el(
      "form",
      { class: "sheet", tabindex: "-1", "aria-label": w.comment, submit: (e) => { e.preventDefault(); commit(); close(); } },
      el("blockquote", {}, textOf(span)),
      el("div", { class: "tags" }, ...tags),
      area,
      el(
        "div",
        { class: "row" },
        el("button", { type: "submit", class: "main" }, w.save),
        el("button", { type: "button", class: "quiet", click: () => cancel() }, w.cancel),
        c ? el("button", { type: "button", class: "quiet remove", click: () => { delete kept.comments[sid]; mark(span); save(); close(); } }, w.remove) : null,
      ),
    );
    area.addEventListener("input", draft);
    form.addEventListener("keydown", (e) => {
      // Escape is a reflex: it closes the box and keeps what was written, as tapping elsewhere does.
      if (e.key === "Escape") form.requestSubmit();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit();
    });
    sheet = form;
    cards.get(sid)?.setAttribute("hidden", "");
    document.body.classList.add("writing");
    (wide.matches ? margin : document.body).append(form);
    layout();
    // On a phone the keyboard would hide the quick words: it comes up when the reader taps the box.
    if (!wide.matches) {
      const r = span.getBoundingClientRect();
      const free = innerHeight - form.offsetHeight;
      if (r.bottom > free - 12 || r.top < bar.offsetHeight) scrollBy({ top: r.bottom > free - 12 ? Math.min(r.bottom - free + 24, r.top - bar.offsetHeight - 12) : r.top - bar.offsetHeight - 24, behavior: "smooth" });
    } else form.scrollIntoView({ block: "nearest" });
    (isPhone() ? form : area).focus({ preventScroll: true });
  };

  /** What is in the open box, or null when it is empty. */
  const written = (): Kept["comments"][string] | null => {
    const text = (sheet?.querySelector("textarea")?.value ?? "").trim();
    const tag = sheet?.querySelector<HTMLElement>("[aria-pressed=true]")?.dataset.tag as Tag | undefined;
    return text || tag ? { text, ...(tag ? { tag } : {}) } : null;
  };
  /** Kept with every letter: a phone may close the page behind the reader's back without a word. */
  const draft = () => {
    if (!openSpan) return;
    const now = written();
    if (now) kept.comments[sidOf(openSpan)] = now;
    else delete kept.comments[sidOf(openSpan)];
    save();
  };
  const cancel = () => {
    if (!openSpan) return;
    const text = written()?.text ?? "";
    if (text && text !== before?.text && !confirm(w.discard)) return;
    if (before) kept.comments[sidOf(openSpan)] = before;
    else delete kept.comments[sidOf(openSpan)];
    mark(openSpan);
    save();
    close();
  };

  /** Keep what is in the open box. Tapping another sentence keeps it too: nothing written is lost. */
  const commit = () => {
    if (!sheet || !openSpan) return;
    draft();
    mark(openSpan);
  };

  // One sentence at a time can take the focus; the arrow keys move it.
  let current: HTMLElement | null = null;
  const rove = (s: HTMLElement | undefined) => {
    if (!s) return;
    current?.removeAttribute("tabindex");
    current?.removeAttribute("role");
    s.setAttribute("tabindex", "0");
    s.setAttribute("role", "button");
    current = s;
  };
  book.addEventListener("click", (e) => {
    const s = (e.target as Element).closest<HTMLElement>(".s");
    if (s && !String(getSelection() ?? "").trim()) open(s);
  });
  book.addEventListener("keydown", (e) => {
    if (e.target !== current || !current) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(current);
    } else if (/^Arrow/.test(e.key)) {
      // After scrolling on, the keys start from what is on screen, not from where they were.
      const r = current.getBoundingClientRect();
      const away = r.bottom < bar.offsetHeight || r.top > innerHeight;
      const next = away ? firstShown() : spans[(order.get(current) ?? 0) + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      rove(next);
      next.focus();
    }
  });

  // ── The end: questions and sending ──
  const last = data.chapters.length < data.titles.length ? w.endOf : w.end;
  const finish = el("section", { class: "finish", lang: document.documentElement.lang }, el("h2", {}, last));
  if (data.questions.length) finish.append(el("p", {}, say(w.questions)));
  data.questions.forEach((q, i) => {
    const area = el("textarea", { rows: "3", id: `q${i}`, input: () => { kept.answers[q] = area.value; save(); } });
    area.value = kept.answers[q] ?? "";
    finish.append(el("label", { for: `q${i}`, lang: data.lang }, q), area);
  });
  finish.append(el("button", { type: "button", class: "main", click: () => openSend() }, w.send));
  book.append(finish);
  if (data.credit) book.append(el("p", { class: "made" }, el("a", { href: CREDIT_URL, target: "_blank", rel: "noopener noreferrer" }, w.madeWith)));

  // A phone's keyboard covers the foot of the page, where the comment box is: lift the box above it.
  const view = window.visualViewport;
  const lift = () => document.documentElement.style.setProperty("--keys", `${Math.max(0, innerHeight - (view?.height ?? innerHeight) - (view?.offsetTop ?? 0))}px`);
  view?.addEventListener("resize", lift);
  view?.addEventListener("scroll", lift);

  // ── Where the reader is ──
  const seen = new Set(kept.reached);
  const timers = new Map<Element, number>();
  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) {
      clearTimeout(timers.get(e.target));
      const index = Number((e.target as HTMLElement).dataset.end);
      // Passing by while looking for another chapter is not reading it.
      if (e.isIntersecting && !seen.has(index)) timers.set(e.target, window.setTimeout(() => { seen.add(index); kept.reached = [...seen].sort((a, b) => a - b); save(); }, 1500));
    }
  });
  for (const c of data.chapters) {
    const end = el("div", { class: "chapter-end", "data-end": String(c.index) });
    document.getElementById(`c${c.index}`)?.append(end);
    watch.observe(end);
  }
  /** The first sentence below the bar. The list is in reading order, so half of it can be skipped each time. */
  const firstShown = (): HTMLElement | undefined => {
    let a = 0;
    let b = spans.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (spans[m].getBoundingClientRect().bottom < bar.offsetHeight + 4) a = m + 1;
      else b = m;
    }
    return spans[a];
  };
  let scrollTimer = 0;
  const onScroll = () => {
    progress.style.transform = `scaleX(${scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)})`;
    clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => {
      const s = firstShown();
      if (!s) return;
      jump.value = scrollY > 200 ? `c${sidOf(s).split(".")[0]}` : "";
      kept.at = scrollY > 200 ? sidOf(s) : undefined;
      storage.set(key, kept);
      if (!book.contains(document.activeElement)) rove(s);
    }, 400);
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", layout);
  wide.addEventListener("change", () => { commit(); close(false); layout(); });
  document.addEventListener("click", (e) => { if (aa.open && !aa.contains(e.target as Node)) aa.open = false; });

  // ── Sending ──
  const makeFile = (): { name: string; text: string } => {
    const chapterTitle = new Map(data.chapters.map((c) => [c.index, c.title]));
    const comments = Object.keys(kept.comments)
      .map((sid) => document.getElementById(`s${sid}`))
      .filter((s): s is HTMLElement => !!s)
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
      .map((s): ReaderComment => {
        const sid = sidOf(s);
        const i = order.get(s) ?? 0;
        return { sid, chapter: chapterTitle.get(Number(sid.split(".")[0])) ?? "", quote: textOf(s).slice(0, QUOTE_MAX), before: textOf(spans[i - 1]).slice(0, AROUND_MAX), after: textOf(spans[i + 1]).slice(0, AROUND_MAX), ...kept.comments[sid] };
      });
    const file: ReaderFile = { v: 1, book: data.book, copy: data.copy, title: data.title, reader: { id: me.id, name: me.name }, at: Date.now(), chapters: data.titles, reached: kept.reached, comments, answers: data.questions.filter((q) => kept.answers[q]?.trim()).map((q) => ({ q, a: kept.answers[q].trim() })) };
    const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return { name: `${plain(data.title) || "book"}-${w.file}-${plain(me.name) || "reader"}.txt`.toLowerCase(), text: writeReaderFile(file, { heading: w.heading, keep: w.keep, tags: w }) };
  };

  const openSend = () => {
    commit();
    close(false);
    const name = el("input", { type: "text", id: "who", autocomplete: "name", maxlength: "80" });
    name.value = me.name;
    const note = el("p", { class: "note", role: "status" });
    const run = (act: (f: { name: string; text: string }) => void | Promise<void>) => () => {
      me.name = name.value.trim();
      if (!me.name) {
        note.textContent = w.needName;
        name.focus();
        return;
      }
      storage.set("me", me);
      void act(makeFile());
    };
    const asFile = (f: { name: string; text: string }) => new File([f.text], f.name, { type: "text/plain" });
    const download = (f: { name: string; text: string }) => {
      const url = URL.createObjectURL(asFile(f));
      const a = el("a", { href: url, download: f.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      note.textContent = say(w.saved, { file: f.name });
    };
    const share = async (f: { name: string; text: string }) => {
      try {
        await navigator.share({ files: [asFile(f)], title: fill(w.heading, { title: data.title, name: me.name }) });
        note.textContent = w.shared;
      } catch (e) {
        // Closing the share menu is not a failure; anything else falls back to saving the file.
        if ((e as Error).name !== "AbortError") download(f);
      }
    };
    const copy = async (f: { name: string; text: string }) => {
      try {
        await navigator.clipboard.writeText(f.text);
        note.textContent = say(w.copied);
      } catch {
        note.textContent = w.noCopy;
      }
    };
    let shares = false;
    try {
      shares = isPhone() && !!navigator.canShare?.({ files: [asFile({ name: "a.txt", text: "a" })] });
    } catch {
      // An old browser: it saves the file.
    }
    const some = total() > 0;
    const dialog = el(
      "dialog",
      { class: "send", "aria-labelledby": "send-title" },
      el("h2", { id: "send-title", tabindex: "-1", autofocus: true }, w.sendTitle),
      ...(some
        ? [
            el("label", { for: "who" }, say(w.sendAsk)),
            name,
            el("p", {}, say(w.sendWhat)),
            el(
              "div",
              { class: "row" },
              shares ? el("button", { type: "button", class: "main", click: run(share) }, w.share) : null,
              el("button", { type: "button", class: shares ? "" : "main", click: run(download) }, w.download),
              el("button", { type: "button", click: run(copy) }, w.copyText),
            ),
            note,
          ]
        : [el("p", {}, w.empty)]),
      el("div", { class: "row" }, el("button", { type: "button", class: "quiet", click: () => dialog.close() }, w.close)),
    );
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    if (some && !me.name && !isPhone()) name.focus();
  };

  spans.forEach((s) => { if (kept.comments[sidOf(s)]) mark(s); });
  rove(spans[0]);
  refreshCount();
  layout();
  const start = kept.at && document.getElementById(`s${kept.at}`);
  if (start) scrollTo({ top: start.getBoundingClientRect().top + scrollY - bar.offsetHeight - 24, behavior: "instant" });
  onScroll();
  // Pictures change the height of the page once they are drawn.
  addEventListener("load", layout);
}
