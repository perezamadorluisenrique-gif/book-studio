# book-studio (command line)

Turn a folder of Markdown notes into a **print-ready PDF for Amazon KDP** and an **accessible EPUB 3**, from a terminal or a CI job. The same free engine as the [Book Studio](https://github.com/perezamadorluisenrique-gif/book-studio) Obsidian plugin and web app. Everything runs on your machine; nothing is uploaded.

```bash
npx book-studio build ./my-book --out dist
```

It needs Node 22 or newer. It writes `dist/<title>-paperback-<trim>.pdf` and `dist/<title>.epub`, and checks the PDF against KDP's paperback rules (trim size, bleed, embedded fonts, page count) before it says "Done".

## Your book folder

One note with `book: true` in its frontmatter lists the chapters; the chapters and images sit beside it:

```markdown
---
book: true
title: My Book
author: Your Name
language: en
trim: 6x9
theme: textbook
---

## Chapters

1. [[01 Intro]]
2. [[02 Next]]
```

A ready-made example is in [`examples/technical-book`](https://github.com/perezamadorluisenrique-gif/book-studio/tree/main/examples/technical-book).

## Options

| Option | What it does |
|---|---|
| `--out <dir>` | where to write the files (default `dist`) |
| `--manifest <file>` | the note that lists the chapters (default: the first with `book: true`) |
| `--format pdf,epub` | make only one of them |
| `--theme`, `--trim`, `--paper` | override the book's style, trim size (`6x9`) or paper (`white`, `cream`, `color`) |
| `--no-check` | skip the KDP check of the PDF |
| `--strict` | fail on warnings too |

Exit code 0 means every file was written and checked; 1 means an error (for example the PDF fails KDP's rules); 2 means a bad command line.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: perezamadorluisenrique-gif/book-studio@main
  with:
    folder: .
```

It uploads the PDF and EPUB as a workflow artifact. See the repository README for the inputs.

## What is not here

The paid features of Book Studio (cover design, extra styles, the accessibility pack, indexes) are not in this package. MIT licensed.
