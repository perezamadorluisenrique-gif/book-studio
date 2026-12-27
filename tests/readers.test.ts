/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { loadBook } from "../src/engine/book";
import { inlineText, type Block, type Book } from "../src/engine/model";
import { clean, readReaderFile, writeReaderFile, type ReaderComment, type ReaderFile } from "../src/readers/comments";
import { buildCopy, sentencesOfBook } from "../src/readers/copy";
import { placeComments } from "../src/readers/place";
import { sentencesOf } from "../src/readers/sentences";
import { READER_EN, readerWords, sending } from "../src/readers/text";
import { READER_LOCALES, SENDING } from "../src/readers/text-locales";
import { LOCALES } from "../src/app/ui-i18n";
import { fsVault } from "./helpers/fsVault";
import { memVault } from "./helpers/memVault";

const cut = (text: string, lang = "en") => sentencesOf(text, lang).map((s) => text.slice(s.start, s.end));
const bookOf = (chapter: string, extra = ""): Promise<Book> => loadBook(memVault({ "Book.md": `---\nbook: true\ntitle: T\nauthor: A\n${extra}---\n1. [[One]]\n`, "One.md": chapter }), "Book.md");

describe("sentences", () => {
  it("keeps titles, initials and what follows a quote with its sentence", () => {
    expect(cut("Mr. Darcy bowed. “Stop!” she said. Then J. R. Smith left… for good. No.")).toEqual(["Mr. Darcy bowed.", "“Stop!” she said.", "Then J. R. Smith left… for good.", "No."]);
    expect(cut("La Sra. Ruiz calló. —¿Quién es? —preguntó ella. Nadie contestó.", "es")).toEqual(["La Sra. Ruiz calló.", "—¿Quién es? —preguntó ella.", "Nadie contestó."]);
  });
  it("cuts Japanese and Chinese, which leave no space", () => {
    expect(cut("雨が降った。彼女は笑った。", "ja")).toEqual(["雨が降った。", "彼女は笑った。"]);
  });
  it("works the same where the browser cannot cut sentences", () => {
    const own = Object.getOwnPropertyDescriptor(Intl, "Segmenter")!;
    Object.defineProperty(Intl, "Segmenter", { value: undefined, configurable: true });
    try {
      expect(cut("Mr. Darcy bowed. “Stop!” she said. Nobody came.")).toEqual(["Mr. Darcy bowed.", "“Stop!” she said.", "Nobody came."]);
    } finally {
      Object.defineProperty(Intl, "Segmenter", own);
    }
  });
  it("loses no word of a real book", async () => {
    const book = await loadBook(fsVault("sample/leyendas"), "Leyendas y rimas.md");
    const paragraphs = (blocks: Block[]): string[] => blocks.flatMap((b) => (b.kind === "paragraph" ? [inlineText(b.inlines)] : b.kind === "blockquote" ? paragraphs(b.blocks) : []));
    const all = book.chapters.flatMap((c) => paragraphs(c.blocks));
    expect(all.length).toBeGreaterThan(300);
    for (const p of all) expect(cut(p, "es").join(" ").replace(/\s+/g, "")).toBe(p.replace(/\s+/g, ""));
  });
});

const client = { js: "0", hash: "x", css: "" };
const copyOf = (book: Book, o: { note?: string; questions?: string[]; last?: number } = {}) => buildCopy(book, { book: "b", copy: "c", note: "", questions: [], page: "https://example.org/read/", ...readerWords(book.meta.language), wordsLang: "en", client, ...o });

describe("the readers' copy", () => {
  it("numbers what can be commented on, the same way in the copy and in the author's view", async () => {
    const book = await bookOf("# One\n\nFirst *one*. Second.[^1] Third\n\n- item\n\n> Quoted.\n\n| a | b |\n|---|---|\n| c | d |\n\n```\ncode\n```\n\n[^1]: A note.\n");
    const html = await copyOf(book);
    const ids = [...html.matchAll(/<span class="s" id="s([\d.]+)">/g)].map((m) => m[1]);
    expect(ids).toEqual(sentencesOfBook(book).map((s) => s.sid));
    expect(html).toMatch(/First <em>one<\/em>\.<\/span> <span class="s" id="s0\.2">Second\.<sup>1<\/sup><\/span>/);
    expect(sentencesOfBook(book).map((s) => s.text)).toEqual(["One", "First one.", "Second.", "Third", "item", "Quoted.", "a", "b", "c", "d", "code", "A note."]);
  });
  it("carries nothing the author did not mean: no markup, no closing of the data, no links", async () => {
    const book = await bookOf("# <img src=x onerror=alert(1)>\n\nSee [this](https://example.com/tracker) </script><script>alert(1)</script>\n");
    const html = await copyOf(book, { note: "</script><script>alert(1)</script>", questions: ["</script><script>alert(1)</script>"] });
    expect(html.match(/<script/g)).toHaveLength(2);
    expect(html).not.toContain("example.com");
    expect(html).not.toMatch(/<img src=x/);
  });
  it("stops at the chapter the author chose", async () => {
    const book = await loadBook(fsVault("sample/oz"), "The Wonderful Wizard of Oz.md");
    const html = await copyOf(book, { last: 2 });
    expect(html.match(/<section class="chapter"/g)).toHaveLength(3);
    expect(html).toContain('id="s2.0"');
    expect(html).not.toContain('id="s3.0"');
  });
});

const file = (comments: ReaderComment[]): ReaderFile => ({ v: 1, book: "b", copy: "c", title: "Ñandú «雨»", reader: { id: "r", name: "Zoë" }, at: 5, chapters: ["One", "Two"], reached: [0], comments, answers: [{ q: "¿Qué?", a: "Nada\nmás" }] });
const comment = (c: Partial<ReaderComment>): ReaderComment => ({ sid: "0.1", chapter: "One", quote: "q", before: "", after: "", text: "hm", ...c });
const words = { heading: "“{title}” by {name}", keep: "keep", tags: { love: "L", confusing: "C", slow: "S", typo: "T" } };

describe("a reader's file", () => {
  const sent = file([comment({ tag: "love", text: "sí 🎉\n----- x -----" })]);
  const text = writeReaderFile(sent, words);
  it("comes back the same, also quoted, wrapped again or with Windows line ends", () => {
    expect(readReaderFile(text)).toEqual({ ok: true, file: sent });
    expect(readReaderFile(text.split("\n").map((l) => `> > ${l}`).join("\r\n"))).toEqual({ ok: true, file: sent });
    expect(readReaderFile(`Hi!\n\n${text.replace(/([A-Za-z0-9+/]{30})\n?/g, "$1\n  ")}\n\nSent from my phone`)).toEqual({ ok: true, file: sent });
  });
  it("can be read by a person", () => {
    expect(text).toContain("“q”\n   → L: sí 🎉");
    expect(text).toContain("¿Qué?\n   → Nada");
  });
  it("says why it cannot be read", () => {
    expect(readReaderFile("hello")).toEqual({ ok: false, why: "none" });
    expect(readReaderFile(text.slice(0, -60))).toEqual({ ok: false, why: "damaged" });
    expect(readReaderFile(text.replace("BS1.", "BS2."))).toEqual({ ok: false, why: "newer" });
    expect(readReaderFile('<script type="application/json" id="bs-copy">')).toEqual({ ok: false, why: "copy" });
  });
  it("keeps only what a file should have", () => {
    expect(clean({ ...sent, reached: [0, 9, "1", 0], comments: [{ quote: 5, text: "x" }, { quote: "a", text: "", tag: "evil" }, { quote: "a", tag: "slow", extra: 1 }] })).toMatchObject({ reached: [0], comments: [{ quote: "a", tag: "slow", text: "" }] });
    expect(clean(null)).toBeNull();
    expect(clean({ v: 1, reader: {} })).toBeNull();
  });
});

describe("finding the sentence again", () => {
  const old = "# One\n\nThe sea was calm. He said nothing. The boat came back at dawn with no one in it. Yes.\n\nShe waited on the pier until noon. Yes. Then she went home.\n";
  const place = async (now: string, quote: string, nth = 0) => {
    const before = sentencesOfBook(await bookOf(old));
    const i = before.map((s, n) => ({ s, n })).filter((x) => x.s.text === quote)[nth].n;
    const c = comment({ sid: before[i].sid, quote, before: before[i - 1]?.text ?? "", after: before[i + 1]?.text ?? "" });
    const [p] = placeComments(sentencesOfBook(await bookOf(now)), [c]);
    return [p.how, p.at?.text, p.at?.sid];
  };
  it("follows it when the book moved, whatever its quotes and dashes became", async () => {
    expect(await place(`# One\n\nA new opening. Another line.\n\n${old.slice(7)}`, "He said nothing.")).toEqual(["same", "He said nothing.", "0.4"]);
  });
  it("tells twin sentences apart by their neighbours", async () => {
    expect(await place(old, "Yes.", 0)).toEqual(["same", "Yes.", "0.4"]);
    expect(await place(old, "Yes.", 1)).toEqual(["same", "Yes.", "0.6"]);
  });
  it("knows a rewritten sentence, even one that kept few words", async () => {
    expect(await place(old.replace("came back at dawn with no one in it", "came home at dawn, empty"), "The boat came back at dawn with no one in it.")).toEqual(["edited", "The boat came home at dawn, empty.", "0.3"]);
  });
  it("says a sentence is gone, and where it was", async () => {
    expect(await place(old.replace(" The boat came back at dawn with no one in it.", ""), "The boat came back at dawn with no one in it.")).toEqual(["gone", "He said nothing.", "0.2"]);
    expect(await place("# Two\n\nAll new here.\n", "He said nothing.")).toEqual(["gone", undefined, undefined]);
  });
  it("puts 500 comments in a long book without freezing the page", async () => {
    const all = sentencesOfBook(await loadBook(fsVault("sample/oz"), "The Wonderful Wizard of Oz.md"));
    const long = Array.from({ length: 5 }, (_, k) => all.map((s) => ({ ...s, sid: `${k}${s.sid}`, text: `${s.text} ${k}` }))).flat();
    const start = performance.now();
    const placed = placeComments(long, long.filter((s) => s.text.length > 40).slice(0, 500).map((s) => comment({ sid: s.sid, quote: `${s.text} changed` })));
    expect(placed.every((p) => p.how === "edited")).toBe(true);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe("the readers' words", () => {
  it("are complete in every language of the app, with the same gaps to fill", () => {
    const gaps = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    expect(Object.keys(READER_LOCALES).sort()).toEqual(LOCALES.filter((l) => l !== "en").sort());
    expect(Object.keys(SENDING).sort()).toEqual([...LOCALES].sort());
    for (const w of Object.values(READER_LOCALES)) {
      expect(Object.keys(w)).toEqual(Object.keys(READER_EN));
      for (const [k, en] of Object.entries(READER_EN)) expect([k, gaps(w[k as keyof typeof w])]).toEqual([k, gaps(en)]);
    }
    for (const s of Object.values(SENDING)) {
      expect(gaps(s.message)).toEqual(["{page}", "{page}", "{title}"]);
      expect(s.file).toMatch(/^[a-z-]+$/);
    }
  });
  it("follow the book's language", () => {
    expect(readerWords("es-MX").lang).toBe("es");
    expect(readerWords("pt").lang).toBe("pt-BR");
    expect(readerWords("it").words).toBe(READER_EN);
    expect(sending("es").file).toBe("para-lectores");
  });
});
