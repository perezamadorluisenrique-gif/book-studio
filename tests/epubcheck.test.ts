import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBook, type Built } from "../src/app/pipeline";
import { auditBook } from "../src/engine/a11y";
import { writeEpub } from "../src/engine/epub";
import type { FontSet } from "../src/engine/fonts";
import { epubcheck, epubcheckAvailable, epubcheckRequired } from "./helpers/epubcheck";
import { testFonts } from "./helpers/fonts";
import { fsVault } from "./helpers/fsVault";
import { memVault } from "./helpers/memVault";

// EPUBCheck is the validator every store runs. This file builds books that use
// every feature the writer supports and runs it on each result.
// Slow (a JVM per book), so it only runs through `npm run check:epub`, which sets EPUBCHECK_REQUIRED=1.
const run = epubcheckRequired();

const png = new Uint8Array(readFileSync("sample/oz/images/emerald-city.png"));

const note = (title: string, body: string, front = "") => `${front ? `---\n${front}\n---\n` : ""}# ${title}\n\n${body}\n`;

const files: Record<string, string | Uint8Array> = {
  "Book.md": `---
book: true
title: "Stress & <Test> \\"Book\\""
subtitle: Every feature at once
author: Ada Writer
language: en
cover: emerald-city.png
cover-alt: A green city
bibliography: refs.bib
nocite: "@*"
publisher: Tiny Press
description: A book that uses everything.
---
## Front matter
- [[Dedication]]
- [[Preface]]
## Chapters
1. [[One]]
2. [[Two]]
3. [[Three]]
## Back matter
- [[Appendix]]
- [[Glossary]]
- [[About]]
`,
  "refs.bib": `@book{lopez2021, author = {L{\\'o}pez, Ana and Roe, B.}, title = {Tides \\& {Time}}, publisher = {Tiny Press}, year = 2021}
@online{web2020, author = {{World Tide Office}}, title = {Tables}, url = {https://example.com/?a=1&b=2}, date = {2020-05-01}}
`,
  "Dedication.md": note("Dedication", "For everyone.", "section: dedication"),
  "Preface.md": note("Preface", "A preface.", "section: preface"),
  "One.md": note("One", `A paragraph with *italic*, **bold**, ~~strike~~, \`code\`, H~2~O, x^2^, a [link](https://example.com/?a=1&b=2), and a [[Two|wikilink]].\\
Second line after a break. As [@lopez2021, p. 3; @web2020] and @lopez2021 say.[^cite]

[^cite]: See also [-@web2020].

{.center}
## Centered heading
### Third level
> A quotation
> over two lines.

> [!note] A callout
> With text.

- one
  - nested
    - deeper
- two

3. starts at three
4. four

- [ ] open task
- [x] done task

| Left | Center | Right |
|:-----|:------:|------:|
| a | b | c |
| *d* | **e** | \`f\` |

\`\`\`
plain code & <angles>
\`\`\`

Inline math $a^2 + b^2 = c^2$ and display:

$$
\\int_0^1 x\\,dx = \\tfrac{1}{2}
$$

![The emerald city seen from far away across the fields](emerald-city.png)

![decorative](emerald-city.png)

![](emerald-city.png)

* * *

A scene break above and a unicode line: ñ é ü ß – — … “quotes” 日本語 😀.

Note one.[^a] Note two.[^b] Same again.[^a]

[^a]: First note, with *style*.
[^b]: Second note.

Reference to [[Three#Sub]] and a bare URL https://example.com/path.

- [ ] A task to do
- [x] A task done
- A plain item next to tasks

![The emerald city, at a size set in Obsidian|300](emerald-city.png)

A very long address: [https://www.researchgate.net/publication/335884269_Biosemiosis_and_Causation_Defending_Biosemiotics](https://example.com/long).
`),
  "Two.md": note("Two", "Plain.\n\n---\n\nAfter a rule.\n\n```js\nconst x = 1 < 2 && 3 > 2;\n```\n", "section: prologue"),
  "Three.md": note("Three", "## Sub\n\nText.[^1]\n\n[^1]: Only note.\n"),
  "Appendix.md": note("Appendix A", "Extra.", "section: appendix"),
  "Glossary.md": note("Glossary", "Term.", "section: glossary"),
  "About.md": note("About the author", "Bio.", "section: other"),
  "emerald-city.png": png,
};

let fonts: FontSet;
let built: Built;

beforeAll(async () => {
  fonts = await testFonts();
  built = await buildBook(memVault(files), "Book.md", fonts);
});

const OUT = "out/epub-check";

/** Validates one EPUB and keeps it in out/epub-check/ so scripts/ace.sh can check its accessibility too. */
async function check(name: string, data: Uint8Array): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}`, data);
  const r = await epubcheck(name, data);
  expect(r.log, name).toBe("");
  expect(r.ok, name).toBe(true);
}

const pack = (b: Built, fonts: FontSet) => writeEpub(b.book, { accessiblePack: true, layout: b.layout, audit: b.audit, claimConformance: true, fonts });

describe.runIf(run)("EPUBCheck", () => {
  it("has the EPUBCheck jar", () => {
    expect(epubcheckAvailable(), "run `npm run epubcheck` once to download it").toBe(true);
  });

  it("passes on a book that uses every feature (free)", async () => {
    await check("features-free.epub", await writeEpub(built.book, { accessiblePack: false, audit: auditBook(built.book, { pageList: false }), fonts }));
  }, 120_000);

  it("passes with the accessibility pack, page list and conformance claim", async () => {
    await check("features-pack.epub", await pack(built, fonts));
  }, 120_000);

  it("passes in the easy reading edition, free and with the pack", async () => {
    const easy = await buildBook(memVault(files), "Book.md", fonts, { easyRead: true });
    await check("features-easy-free.epub", await writeEpub(easy.book, { accessiblePack: false, audit: auditBook(easy.book, { pageList: false }), fonts }));
    await check("features-easy-pack.epub", await pack(easy, fonts));
  }, 120_000);

  it("passes without embedded fonts", async () => {
    await check("features-nofonts.epub", await writeEpub(built.book, { accessiblePack: false, audit: auditBook(built.book, { pageList: false }) }));
  }, 120_000);

  for (const language of ["es", "de", "fr", "ja", "pt-BR"]) {
    it(`passes in ${language}`, async () => {
      const b = await buildBook(memVault({ ...files, "Book.md": (files["Book.md"] as string).replace("language: en", `language: ${language}`) }), "Book.md", fonts);
      await check(`lang-${language}.epub`, await pack(b, fonts));
    }, 120_000);
  }

  const books: [string, string][] = [
    ["sample/oz", "The Wonderful Wizard of Oz.md"],
    ["sample/leyendas", "Leyendas y rimas.md"],
    ["tests/fixtures/books/dialogo-es", "Marianela (muestra).md"],
    ["tests/fixtures/books/ensayo-es", "Ariel (muestra).md"],
    ["tests/fixtures/books/largo-de", "Die Verwandlung.md"],
  ];
  for (const [dir, manifest] of books) {
    it(`passes on ${dir}, free and with the pack`, async () => {
      if (!statSync(dir).isDirectory() || !readdirSync(dir).length) throw new Error(`${dir} is missing`);
      const b = await buildBook(fsVault(dir), manifest, fonts);
      const id = dir.split("/").pop()!;
      await check(`${id}-free.epub`, await writeEpub(b.book, { accessiblePack: false, audit: auditBook(b.book, { pageList: false }), fonts }));
      await check(`${id}-pack.epub`, await pack(b, fonts));
    }, 240_000);
  }
});
