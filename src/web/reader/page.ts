// The page that opens a readers' copy where a file cannot run its own program: the iPhone's preview, or a phone app
// that hands the file over with no memory of its own. The copy is read here, on the device, and kept for next time.

import type { CopyData } from "../../readers/copy";
import { readerWords } from "../../readers/text";
import { openCopy } from "./open";
import { applyLook, el, fill, looks, startReader, storage } from "./reader";

/** What reader.ts keeps for a copy, as far as this page needs it. */
const commentsOn = (copy: string): number => Object.keys(storage.get<{ comments?: object }>(`copy:${copy}`)?.comments ?? {}).length;
/** Only Safari's engine, which every iPhone browser uses, has this event. */
const safari = "GestureEvent" in window;
/** Safari clears what a page keeps after a week without a visit, unless the page is on the Home Screen. */
const forgets = safari && !matchMedia("(display-mode: standalone)").matches;

interface KeptBook {
  copy: string;
  title: string;
  author: string;
  opened: number;
  html: string;
}

const db = (): Promise<IDBDatabase> =>
  new Promise((ok, no) => {
    const r = indexedDB.open("book-studio-reader", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("books", { keyPath: "copy" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error ?? new Error("No storage"));
  });

async function books<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const d = await db();
    return await new Promise<T>((ok, no) => {
      const tx = d.transaction("books", mode);
      const r = act(tx.objectStore("books"));
      tx.oncomplete = () => { d.close(); ok(r.result); };
      tx.onerror = tx.onabort = () => { d.close(); no(tx.error ?? new Error("Not saved")); };
    });
  } catch {
    // A private window: the book can still be read, only not kept.
    return null;
  }
}

const { lang, words: w } = readerWords(navigator.language || "en");
const home = document.getElementById("home")!;

function show(book: HTMLElement, data: CopyData): void {
  home.remove();
  // A copy made by an older Book Studio lacks the words added since.
  data.words = { ...readerWords(data.lang).words, ...data.words };
  document.title = data.title;
  document.documentElement.lang = readerWords(data.lang).lang;
  document.body.append(book);
  startReader(book, data, { back: () => { location.hash = ""; location.reload(); } });
}

function openBook(html: string): boolean {
  const opened = openCopy(html);
  if (!opened) return false;
  const { book, data } = opened;
  void books("readwrite", (s) => s.put({ copy: data.copy, title: data.title, author: data.author, opened: Date.now(), html } satisfies KeptBook));
  history.replaceState(null, "", `#${encodeURIComponent(data.copy)}`);
  show(book, data);
  const hint = book.querySelector(".hint");
  void (async () => {
    const safe = (await navigator.storage?.persist?.().catch(() => false)) ?? false;
    if (forgets && !safe) hint?.after(el("p", { class: "hint" }, w.weekly));
    // A second copy of the same book starts empty: say where the comments on the first one are.
    const others = (await books<KeptBook[]>("readonly", (s) => s.getAll() as IDBRequest<KeptBook[]>)) ?? [];
    const old = others.filter((b) => b.copy !== data.copy && b.title === data.title && commentsOn(b.copy)).sort((a, b) => b.opened - a.opened)[0];
    if (old && !commentsOn(data.copy)) hint?.after(el("p", { class: "hint warn" }, w.earlier, " ", el("button", { type: "button", class: "quiet", click: () => { location.hash = encodeURIComponent(old.copy); location.reload(); } }, w.openEarlier)));
  })();
  return true;
}

async function drawHome(): Promise<void> {
  document.documentElement.lang = lang;
  document.title = w.openTitle;
  applyLook(looks());
  const problem = el("p", { class: "note", role: "alert" });
  const file = el("input", {
    type: "file",
    id: "file",
    // Elsewhere a phone may not know the file is a web page and would grey it out.
    accept: safari ? ".html,.htm" : undefined,
    change: () => {
      const f = file.files?.[0];
      if (!f) return;
      void f.text().then((t) => {
        if (!openBook(t)) problem.textContent = w.badFile;
        file.value = "";
      });
    },
  });
  home.replaceChildren(el("h1", {}, w.openTitle), el("p", {}, w.openIntro), el("label", { class: "main choose", for: "file" }, w.choose), file, problem);
  const list = ((await books<KeptBook[]>("readonly", (s) => s.getAll() as IDBRequest<KeptBook[]>)) ?? []).sort((a, b) => b.opened - a.opened);
  if (!list.length) return;
  home.append(
    el("h2", {}, w.kept),
    el(
      "ul",
      {},
      ...list.map((b) => {
        const li: HTMLLIElement = el(
          "li",
          {},
          el("button", { type: "button", class: "kept", click: () => { if (!openBook(b.html)) problem.textContent = w.badFile; } }, el("strong", {}, b.title), el("span", {}, [b.author, new Date(b.opened).toLocaleDateString(lang, { day: "numeric", month: "short" }), commentsOn(b.copy) && fill(w.commentCount, { n: String(commentsOn(b.copy)) })].filter(Boolean).join(" · "))),
          el("button", {
            type: "button",
            class: "quiet",
            "aria-label": `${w.forget}: ${b.title}`,
            click: () => {
              if (!confirm(fill(w.forgetAsk, { title: b.title }))) return;
              void books("readwrite", (s) => s.delete(b.copy)).then(() => { storage.remove(`copy:${b.copy}`); li.remove(); });
            },
          }, w.forget),
        );
        return li;
      }),
    ),
  );
}

async function start(): Promise<void> {
  // Reloading (or coming back to the tab) opens the same book again.
  const id = decodeURIComponent(location.hash.slice(1));
  const kept = id ? await books<KeptBook | undefined>("readonly", (s) => s.get(id) as IDBRequest<KeptBook | undefined>) : null;
  if (kept && openBook(kept.html)) return;
  await drawHome();
}

void start();
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => undefined);
