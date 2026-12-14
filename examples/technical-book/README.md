# Technical book template

A small technical book written in Markdown, built into a **KDP print PDF** and an **EPUB 3** by [Book Studio](https://github.com/perezamadorluisenrique-gif/book-studio). Copy this folder (or use it as a template), replace the text with yours, push, and the workflow publishes both files as a download on every change.

```bash
npx book-studio build . --out dist     # on your machine
```

- `Field Guide to Small CLIs.md` is the book note: `book: true`, the title, the author, the trim size and the list of chapters.
- `Chapters/` holds one note per chapter. Code blocks, tables, footnotes and task lists all work.
- `.github/workflows/build-book.yml` is the whole automation: copy it to the root of your own repository. It uploads the PDF and EPUB as a workflow artifact named `book`.

Everything runs on the runner; nothing is sent to a service.
