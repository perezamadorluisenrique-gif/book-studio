# Book Studio

You already wrote the book in your notes. Turn it into a paperback PDF ready for Amazon KDP and an EPUB for ebook stores, without leaving Obsidian.

[![Install free](https://raw.githubusercontent.com/perezamadorluisenrique-gif/book-studio/main/docs/install-free.svg)](https://obsidian.md/plugins?id=book-studio)

![Plain notes become the facing pages of a printed book, shown in four of the styles, with the buttons to export a print PDF and an EPUB](https://raw.githubusercontent.com/perezamadorluisenrique-gif/book-studio/main/docs/cover.gif)

Free and open source, on desktop and mobile. Your manuscript never leaves your device. Not on Obsidian? [Try it in your browser](https://perezamadorluisenrique-gif.github.io/book-studio/).

## Book Studio Pro: for when you're ready to sell

[![The same book shown in six of the twelve styles, with Thriller, Romance and Fantasy marked as Pro](https://raw.githubusercontent.com/perezamadorluisenrique-gif/book-studio/main/docs/pro.png)](https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=readme-book-studio)

- **Thriller, Romance and Fantasy styles**, on top of the nine free ones.
- **Paperback, hardcover and ebook from the same notes**, each with its own ISBN, exported together.
- **An index with page numbers**, box sets and an accessible EPUB.

[![See Book Studio Pro](https://raw.githubusercontent.com/perezamadorluisenrique-gif/book-studio/main/docs/see-pro.svg)](https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=readme-book-studio)

**$29, one-time payment.** No subscription: it is yours to keep on up to 3 devices, with a year of updates. For Obsidian on a computer. It includes everything in the free Book Studio.

## How it works

Turn a folder of Markdown notes into a **print-ready paperback PDF** for Amazon KDP and an **EPUB 3** for every ebook store. Everything happens on your device: your manuscript is never uploaded anywhere.

No Pandoc, no LaTeX, nothing else to install, and it works on Obsidian mobile too.

![Book Studio in Obsidian: book settings, export buttons and a facing-pages preview](https://raw.githubusercontent.com/perezamadorluisenrique-gif/book-studio/main/docs/screenshot.png)

**[Try the web app →](https://perezamadorluisenrique-gif.github.io/book-studio/)** The web app opens with a sample book, *The Wonderful Wizard of Oz*, already typeset.

Book Studio comes in two forms that share one engine and one interface:

- **An Obsidian plugin.** It works on the vault you write in, rebuilds the preview as you type and saves exports to a vault folder.
- **A web app.** Open a folder of Markdown files, such as your vault, in the browser, or write a book right there: it has a chapter editor, a book-details form, a cover image, and a **Publish checklist** of what KDP still needs. You can also import a Word (`.docx`), Markdown or text manuscript. Books you write in the web app are kept in your browser only. Nothing is uploaded.

Book Studio is free: unlimited books, every KDP trim size, the Classic, Modern, Elegant, Non-fiction, Large Print, Literary, Minimal, Memoir and Textbook themes, footnotes at the page foot, the full wraparound cover, the KDP preflight and details sheet, the print PDF and EPUB 3. What the paid edition adds is under [What is free and what is Pro](#what-is-free-and-what-is-pro).

## Features

- **One note is the book.** A manifest note lists the chapters as links, in order, under *Front matter*, *Chapters* and *Back matter*. Its properties hold the title, author, theme and trim. To reorder chapters, reorder the links.
- **Real typesetting.** Knuth–Plass line breaking, hyphenation in the book's language, smart quotes and dashes, old-style figures and small caps where the theme calls for them. Widows and orphans are avoided.
- **Easy reading, one click.** A switch in the settings bar sets the PDF and the EPUB for readers with dyslexia or low vision: Atkinson Hyperlegible type, wider spacing, 1.5 line spacing, text not justified, bold instead of italics. Free, over any style.
- **Themes with character.** Drop caps, ornamental scene breaks, chapter openers, part pages and running heads. Themes: Classic, Modern, Elegant, Non-fiction, Large Print, Literary, Minimal, Memoir and Textbook, plus the genre themes Thriller, Romance and Fantasy in Pro.
- **Ready for KDP.**
  - The 6" × 9" trim, the most common paperback size.
  - Inside margins that grow with the page count, as KDP requires.
  - Optional bleed, embedded fonts, chapters that open on a right-hand page, and padding to KDP's 24-page minimum.
  - The spine width is reported for your cover designer.
- **Front and back matter, built for you.** Half title, title page, copyright page (with ISBNs, edition and publisher), dedication, epigraph and table of contents, plus "Also by" and any notes you list.
- **Live paged preview.** Each page appears exactly as it will print. Zoom to fit the page or the width, and check facing pages side by side.
- **EPUB 3 for every store.** Semantic XHTML, a navigable table of contents and landmarks, embedded fonts, the cover, and the book's language on every page. Exports pass [EPUBCheck](https://www.w3.org/publishing/epubcheck/) with no messages.
- **Diagrams.** ```` ```mermaid ```` blocks print as figures, sized to the page, with their `accTitle`/`accDescr` as the description. See [Diagrams (Mermaid)](#diagrams-mermaid).
- **Beta readers without accounts.** In the *Readers* tab, make a copy of the book that opens in any browser. Your reader comments on any sentence, on a computer or a phone, and sends you back a small text file; you see each comment beside its sentence, even if you changed the text since. Nothing goes through a server. One reader per book. See [Beta readers](#beta-readers).
- **A Word copy for your editor.** The *Word* tab makes one Word document of the whole book: every chapter in order, with its pictures and footnotes.
- **In your language.** The interface is in English, Spanish, German, French, Brazilian Portuguese, Russian, Simplified Chinese, Japanese and Korean.
- **Problems tab.** Broken links, missing images and chapters that can't be found are listed with the note and line they come from; in Obsidian, a click opens it.

## Writing a book

Create a note with `book: true` in its properties. That note is the manifest:

```markdown
---
book: true
title: The Lighthouse Keeper
subtitle: A Novel
author: Jane Doe
language: en
publisher: Harbor Press
isbn: 978-1-23456-789-7
ebook-isbn: 978-1-23456-790-3
copyright: "© 2026 Jane Doe. All rights reserved."
dedication: For my mother.
cover: images/cover.jpg
theme: classic
trim: 6x9
---

## Front matter
- [[Foreword]]

## Chapters
### Part One: The Sea
1. [[The Storm]]
2. [[Landfall|The Shore]]
3. ~~[[Cut Scene]]~~
### Part Two: The Light
4. [[The Keeper]]
5. [[Interlude]] unnumbered

%% Ideas for later:
- [[Sequel hook]]
%%

## Back matter
- [[Acknowledgments]]
- [[About the Author]]
```

- **Sections.** Links under *Front matter*, *Chapters* and *Back matter* go to those parts of the book. Section names in other languages work too ("Capítulos", "Kapitel", "Chapitres").
- **Parts.** A subheading inside *Chapters* starts a part, which gets its own part page.
- **Titles.** A chapter's title comes from the link alias (`[[Landfall|The Shore]]`), then the note's `title` property, then the file name. Leading numbers in file names, such as "01 The Cyclone", are dropped.
- **Drafts and comments.** A ~~struck-out~~ link is left out of the build. Anything inside `%% … %%` is ignored.
- **Unnumbered chapters.** Write `unnumbered` after a link, or set `numbered: false` in the chapter note. Front and back matter are never numbered.
- **Starting from a folder.** In Obsidian, *Create book from current folder* writes a manifest that lists the folder's notes.

Chapter notes are ordinary Markdown:
- **Scene breaks.** `* * *`, `***`, `---` or `# # #` on a line of its own become the theme's ornament.
- **Images.** `![[map.png|A hand-drawn map of the island]]` uses the alias as the image description. Write `decorative` as the alias for an image that carries no meaning.
- **Image sizes.** A width written as in Obsidian (`![[map.png|300]]`, `![[map.png|A map|300x200]]` or `![A map|300](map.png)`) keeps the same share of the line it has in Obsidian's reading view: 350 pixels is half the text width, 700 or more is the full width. Without a width, an image is printed at its natural size, never wider than the text.
- **Links.** `[[Note#Heading]]` prints as "Note > Heading", as Obsidian shows it, and `[[Note|alias]]` prints the alias. Long web addresses break after a `/` or before punctuation, so they never run past the margin, in tables too.
- **Task lists.** `- [ ]` and `- [x]` print with an empty or ticked box instead of a bullet. In the EPUB, screen readers say "Done" or "To do".
- **Block embeds.** `![[Note#^id]]` brings in the paragraph, list item or table marked `^id` in that note, with its footnotes.
- **Citations.** `[@garcia2020, p. 33]` prints a citation and adds the work to the references. See [Citations and bibliography](#citations-and-bibliography).
- **Footnotes, block quotes, lists, tables and poetry** are all supported. For poetry, keep the line breaks. Long lines in code blocks wrap at a space or punctuation.

### Manifest properties

| Property | Meaning |
| --- | --- |
| `title`, `subtitle`, `author` (or `authors`) | Title page, metadata and running heads |
| `language` | Hyphenation, quote style and EPUB language, for example `en`, `es`, `de`, `fr` |
| `publisher`, `year`, `edition`, `copyright` | Copyright page |
| `isbn`, `ebook-isbn` | Print ISBN on the copyright page; ebook ISBN as the EPUB identifier |
| `description`, `subjects` | Store description and subjects in the EPUB metadata |
| `series`, `series-number`, `also-by` | Series metadata and the "Also by" page |
| `dedication`, `epigraph`, `epigraph-source` | Their own pages in the front matter |
| `cover` | Cover image for the EPUB |
| `theme` | `classic`, `modern`, `elegant`, `nonfiction` or `large-print`; the genre themes `thriller`, `romance` and `fantasy` need Pro |
| `trim` | Any of the sixteen KDP trims, for example `6x9`, `5x8` or `5.5x8.5` |
| `binding` | `paperback` (default) or `hardcover`: hardcover offers 5 trims (`5.5x8.5`, `6x9`, `6.14x9.21`, `7x10`, `8.25x11`), 75 to 550 pages and its own cover sheet (the sheet's total size is not on KDP's help pages, so check it against KDP's cover calculator) |
| `paper` | `white`, `cream` or `color`: sets the spine width |
| `footnotes` | `end` (default) for notes at the end of the book, `chapter` for notes at the end of each chapter, or `page` for notes at the foot of the page. With `page`, a note called several times in a chapter is printed once, on the page of its first call, and later calls repeat its number; `every-page` prints it again on every page that calls it |
| `bibliography` | One or more `.bib` or CSL-JSON files with your references |
| `citation-style` | `apa` (default), `iso690` or `vancouver` |
| `nocite` | Works to list without citing them: `"@garcia2020, @roe2019"`, or `"@*"` for all of them. Keep the quotes: YAML does not allow a value that starts with `@` |
| `pdf-links` | `true` makes citations clickable in the PDF. Off by default, because KDP asks for print files without annotations |
| `index-terms` | A list of words and phrases for the back-of-book index (Pro) |
| `translation` | The book note of this book's translation, as a link: `"[[El faro]]"`. Prints both on facing pages (Pro) |
| `editions` | A block of editions, each with its own settings, ISBN and `format: print` or `epub` (Pro) |
| `back-blurb`, `author-bio`, `author-photo`, `tagline` | Back cover text, author photo and the cover's tagline |
| `cover-background`, `cover-ink`, `spine-title` | Cover colours and the spine text |
| `bleed` | `true` when images run off the page edge |
| `chapter-start` | `recto` (right-hand pages, the default) or `any` |
| `running-heads` | `author-title`, `title-chapter` or `none` |
| `toc`, `half-title`, `hyphenate`, `smart-quotes` | Turn those features on or off |
| `font-size` | Body size in points, from 7 to 24 |
| `scene-break` | Glyph to use for scene breaks, such as `❦` |
| `chapter-image`, `chapter-image-alt` | In a chapter note (not the book note): a picture that opens the chapter, above the title, in every style. Describe it in `chapter-image-alt`, or write `decorative`. A warning appears when it would print under 300 ppi |

The studio's toolbar can override the theme and trim for a single export without editing the note.

**Hyphenation.** Words are split by language patterns (Spanish, Catalan, Galician, Basque, English, French, German, Italian, Portuguese and Dutch), never in capitalised acronyms or in words with digits, and a name in the middle of a sentence is split less willingly. To say where a word may split, put a soft hyphen (U+00AD) there: the word then splits only at those points. To keep a word whole, put a word joiner (U+2060) anywhere inside it. Neither character is printed.

## Longform projects

If you write with the [Longform](https://github.com/kevboh/longform) plugin, right-click the project's index note and choose **Create book from this Longform project**. It adds one book note, for the title, author, size and front and back matter; the chapters and their order are read from the project every time, so what you change in Longform changes in the book. Your project is not touched.

- A scene with no scenes under it is a chapter.
- Scenes indented under another are part of its chapter, after a scene break.
- With two levels of indent, the top one becomes parts. `longform-chapter-level` in the book note changes which level is the chapter.
- A single-note project is cut into chapters at its `#` headings.
- Notes that Longform does not list are left out, and Book Studio names them in its list of problems.

In the web app, open or import the folder (or a .zip) that holds the project. A book imported into My books is a copy: later changes in Longform do not reach it.

## Citations and bibliography

Free, in the plugin and in the web app. Export your references from Zotero (with or without Better BibTeX), Mendeley, JabRef or another manager as `.bib` or CSL-JSON, and name the file in the book note:

```yaml
bibliography: references.bib
citation-style: apa
```

In the web app, add the file under **Book: details → Citations and bibliography**. Then cite with the key each reference has in the file, as in Pandoc:

| You write | APA prints |
| --- | --- |
| `[@garcia2020]` | (García, 2020) |
| `[@garcia2020, p. 33]` | (García, 2020, p. 33) |
| `[see @garcia2020; @roe2019]` | (see García, 2020; Roe, 2019) |
| `@garcia2020 says` | García (2020) says |
| `[-@garcia2020]` | (2020) |

- **Styles.** APA 7, ISO 690 (author and year) and Vancouver (numbers in order of appearance). The words follow the book's language in English and Spanish; other languages get the English words and a note in Problems.
- **References.** Only the works you cite are listed, at the end of the book or in the chapter with `section: bibliography`. In the EPUB, each citation links to its reference.
- **Missing keys.** A key that is not in the file prints as `[@key?]`, or `@key?` among other works; `@key` in a sentence stays as you typed it, since it may be a user name. Problems lists all of them with their chapter.
- **Capitals in English titles.** APA, ISO and Vancouver lower the capitals of ordinary words. That happens only when the `.bib` file marks the names to keep in braces, `{New York}`, as Zotero with Better BibTeX does; in any other file, titles print as written.
- **A literal `@`.** Write `\@name` to keep a word as it is. Without a `bibliography`, nothing changes in your text.
- **Limits.** These three styles are written for Book Studio; it does not read CSL style files. The Word export keeps citations as you typed them. Check the list against your publisher's or university's guide before you hand it in.

## Diagrams (Mermaid)

A fenced code block marked `mermaid` becomes a figure in the PDF and the EPUB:

````markdown
```mermaid
graph TD
  accTitle: Order flow
  accDescr: An order goes from the cart to payment to shipping.
  A[Cart] --> B[Pay] --> C[Ship]
```
````

- **Look.** Diagrams use Mermaid's black-and-white `neutral` theme, which prints well on a black-ink interior. A diagram that sets its own theme with `%%{init: …}%%` keeps it.
- **Size.** A diagram prints at its own size; a wider one is scaled down to the text block and a very tall one to the page. Nothing is ever cropped or pushed into the margins.
- **Turned.** Put `%% landscape` on a line of its own inside the diagram to print it turned a quarter turn clockwise, so its long side runs up the page (the PDF only; the EPUB keeps it upright). It is a Mermaid comment, so Obsidian and other tools ignore it and show the diagram as usual.
- **Resolution.** It is drawn as a PNG at 300 ppi or more at the size it prints, for both the PDF and the EPUB, so KDP's image check passes. A diagram so large that a phone could not hold it at that resolution is drawn smaller and gets the usual ppi warning.
- **Description.** Screen readers read `accTitle` and `accDescr` as the picture's description. A diagram without them gets a warning in the Problems tab.
- **Errors.** If Mermaid can't read a diagram, the Problems tab shows Mermaid's message and the block prints as code, so the export still works.
- **Where it draws.** In Obsidian the plugin uses Obsidian's own Mermaid, so it adds nothing to the download. The web app downloads Mermaid (about 1.6 MB) only when a book has a diagram, and saves it then, so that book also works offline afterwards; visitors whose books have no diagrams never download it. A book whose first diagram is added while offline shows its diagrams as code, with a warning, until the app is next online.
- **Limits.** Labels are set in the device's sans-serif font, not the book's font. A diagram is a picture, so its text can't be selected or searched in the EPUB. Clicks and links inside a diagram don't work in print.

## Importing a manuscript (web app)

In **My books**, choose *Import a manuscript* and pick a Word (`.docx`), `.md` or `.txt` file, or paste the text. It becomes a new book; every `# Heading`, "Chapter 3" or "Capítulo 3" line starts a chapter. From Word it keeps headings, bold and italic, lists, quotes, footnotes, links, page breaks and PNG or JPG pictures with their alt text. It leaves out tables, text boxes, equations, comments and the table of contents, and a report lists what was left out. Old `.doc` files are not read: save them as `.docx` first.

## Command line and GitHub Action

Build the same free PDF and EPUB from a folder of Markdown without Obsidian or a browser: `node scripts/build-cli.mjs` makes the `book-studio` command in `out/cli/` (also on npm as `book-studio`: `npx book-studio build <folder>`).

```bash
node out/cli/book-studio.mjs build examples/technical-book --out dist
```

It writes the KDP paperback PDF and the EPUB 3, and checks the PDF against KDP's paperback rules. Options are in `scripts/cli/README.md`. In a GitHub repository that holds your book, the Action does the same and uploads the files as a workflow artifact:

```yaml
- uses: actions/checkout@v4
- uses: perezamadorluisenrique-gif/book-studio@v1
  with:
    folder: .
```

A ready-to-copy technical book with that workflow is in `examples/technical-book/`. Before a change to the CLI, run `npm run check:cli` (builds the example and runs EPUBCheck on it).

## Beta readers

1. In the *Readers* tab, write a note and your questions if you like, choose how much of the book to send, and press *Make the readers' copy*. You get one `.html` file and a message to send with it. The copy ends with a small "Made with Book Studio" link; untick it if you prefer the copy without it.
2. On a computer the reader opens the file. On a phone they open the reader page named in the message and choose the file there, because phones show attached pages without letting them work. The page keeps the book on the phone, so it also opens without a connection.
3. The reader touches a sentence, marks it (loved it, confusing, slow, typo) or writes a comment, and at the end sends you a small `.txt` file, or its text pasted in a mail.
4. Add that file in the *Readers* tab. Comments on sentences you have changed say what the reader read; comments on sentences you removed are kept too.

The copy is the whole text of the book in a file: send it to people you trust, as you would send a PDF. The reader page has no server behind it: the book and the comments stay in the reader's browser until they send them to you.

## What is free and what is Pro

This repository and its releases are the **free edition**, and everything above is in it. [Book Studio Pro](https://plugins.bolsterfy.com/plugins/book-studio-pro?ref=readme-book-studio) is a separate, paid edition (one-time payment), on sale now; its code is not in this repository. It adds:

- **Genre themes**: Thriller, Romance and Fantasy, and the ones to come.
- A **back-of-book index** built from `index-terms`.
- **Editions**: describe a paperback, a large-print edition and an ebook in the manifest and export them together, each with its own ISBN, cover and report.
- **Several beta readers together**: every reader's comments in one list, the paragraphs where they agree, how far each one read, and the list saved as Markdown.
- **Your editor's corrections back from Word**: choose the document your editor sent back and see each tracked change and comment in its chapter; accept or reject them one by one, and the accepted ones are written in your notes, with one button to undo. What has no exact place is listed for you to do by hand, never guessed.
- **Bilingual editions**: the original on left-hand pages and your translation facing it, each paragraph level with its counterpart; in the ebook, each translated paragraph comes under its original.
- **Box sets**, twelve more cover templates and the **accessible EPUB pack**.

Free, and never Pro again: every trim size, the Elegant, Non-fiction and Large Print themes, footnotes at the page foot, the **full cover** (front, spine and back with barcode space, at the size KDP expects), the **KDP preflight** (page count, margins, images, blank runs, ISBN, metadata, spine and the PDF itself, with an HTML report; it reduces rejections, and KDP's own review makes the final decision) and the **KDP details sheet** (title, description, keywords and categories ready to paste). The list lives in `src/engine/entitlements.ts`, and `tests/entitlements.test.ts` makes sure nothing an earlier version let you do is ever taken away.

**Pro tips (static, inside this plugin and the web app only).** Now and then Book Studio shows one fixed line about Book Studio Pro, right where it would help, with a *Learn more* button and a *Don't show again* button. In the plugin and in the web app's studio (the settings bar above the preview) the line appears when a book uses a Pro theme, or when you choose a hardcover. In the web app it also appears once at the foot of the *Publish checklist* window, about hardcover editions, the sales kit or an EPUB for each store. A place shows its line at most once every 14 days, and never more than one at a time. The text is bundled with the app and sends nothing: no network request, no counting; the only thing kept is the date each place last showed its line, next to your other settings. *Learn more* opens the public Book Studio Pro page in your browser, with `?ref=` and the place so the page knows which line you used. Turn the lines off with **Settings → Book Studio → Show Pro tips**, or with *Don't show again* (the web app has no settings page, so there that button is the switch). The free KDP tools on the website have a link to the free web app instead; they show no Pro tips.

## Network use

- The free edition makes **no network requests**: no telemetry, no analytics, no account, and your notes and books never leave your device. The Pro tips are fixed text and send nothing either.
- Author: Siulved54.

## Privacy

- **Your notes, images and exports never leave your device.** Parsing, typesetting and PDF and EPUB generation all run locally.
- **There are no network requests** (see "Network use" above). The web app loads only its own files (the sample book and fonts) from the site it is served from. There is no account, no telemetry, no analytics and no ads.
- The plugin keeps its settings in its `data.json` in your vault. The web app keeps them in your browser's local storage.

## Free template

[`templates/starter-book`](templates/) is a small ready-to-write book that uses only free features. Copy it into your vault and open the studio. For numbered reports, see the free template in [Section Numbering](https://github.com/perezamadorluisenrique-gif/section-numbering/tree/main/templates).

## Installing

### Obsidian

Search for **Book Studio** under *Settings → Community plugins → Browse*. To install by hand instead:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/perezamadorluisenrique-gif/book-studio/releases/latest).
2. Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/book-studio/`.
3. Enable **Book Studio** under *Settings → Community plugins*.

Open the studio from the ribbon icon or the command palette. The commands are *Open studio*, *Export print PDF*, *Export EPUB* and *Create book from current folder*. Exports are saved to the folder chosen in settings, *Book Studio exports* by default. The plugin works on desktop and mobile and needs Obsidian 1.7.2 or later.

### Web app

Open [the web app](https://perezamadorluisenrique-gif.github.io/book-studio/) and choose **Open a folder** to load your own notes. To host it yourself, `npm run build:web` writes a static site to `dist/web/` that any static host can serve.

The site also has guides for KDP authors in [English](https://perezamadorluisenrique-gif.github.io/book-studio/en/) and [Spanish](https://perezamadorluisenrique-gif.github.io/book-studio/es/) (trim sizes and margins, accessible EPUB, Markdown to book, a comparison with other formatters) and two sample books to download as print PDF, EPUB and Markdown source: *The Wonderful Wizard of Oz* and Bécquer's *Leyendas y rimas* (`?sample=leyendas` opens it in the app).

## Development

```sh
npm install
npm run build          # plugin (main.js, styles.css)
npm run build:all      # plugin and web app
npm run build:web      # the web app, the sample downloads and the guide pages (dist/web/)
npm run downloads      # sample PDFs, EPUBs and source zips; fails if a PDF breaks a KDP rule
npm run epubcheck      # W3C EPUBCheck on the sample EPUBs (needs Java)
npm run dev            # unminified builds with source maps
npm run typecheck
npm run lint           # ESLint with Obsidian's plugin review rules
npm test               # Vitest: parsing, layout, EPUB, audit, KDP check, guide pages
npm run sample         # render the sample book to out/ from the command line
```

The guide pages are Markdown in `site/en/` and `site/es/`, built by `scripts/site.mjs` (no JavaScript on the pages, no requests to other hosts). Their facts and sources are in `docs/web-launch/FACTS.md`.

`npm run sample` runs the same pipeline from Node, which helps when checking output. Its script, `scripts/render-sample.ts`, is a development tool that reads and writes files with `node:fs` and `node:path`; it is not part of the plugin, which never touches the file system outside Obsidian's vault API:

```sh
npm run sample -- path/to/folder
npm run sample -- --theme modern --out out/oz-modern
```

### Layout

```
src/engine/    Parsing, typesetting, PDF, EPUB and checks (no DOM, no Obsidian)
src/app/       The studio UI shared by both hosts: toolbar, preview, export dialogs
src/preview/   Canvas renderer for the paged preview
src/obsidian/  Plugin entry: view, commands, settings, vault access
src/web/       Web app entry: folder picker, downloads, local storage
tests/         Vitest suites
scripts/       Command-line renderer and build scripts
sample/oz/     The sample book
fonts/         Bundled typefaces
```

## Credits and licenses

- Book Studio is released under the [MIT License](LICENSE).
- The bundled fonts are under the [SIL Open Font License 1.1](fonts/OFL.txt): EB Garamond, Crimson Pro, Cormorant Garamond, Montserrat, Atkinson Hyperlegible, Inconsolata and STIX Two Math (formulas).
- The text of *The Wonderful Wizard of Oz* (L. Frank Baum, 1900) is in the public domain. The sample's cover and illustration were made for this project and are under the MIT License.
- Libraries: [pdf-lib](https://pdf-lib.js.org), [fontkit](https://github.com/foliojs/fontkit), [JSZip](https://stuk.github.io/jszip/), [marked](https://marked.js.org), [yaml](https://eemeli.org/yaml/) and [hyphen](https://github.com/ytiurin/hyphen).

## More plugins by Siulved54

| Plugin | What it does | Source |
| --- | --- | --- |
| [Shared Blocks](https://obsidian.md/plugins?id=shared-blocks) | Write a block of text once and reuse it in any note. Edit the source and every reference re-renders live. | [shared-blocks](https://github.com/perezamadorluisenrique-gif/shared-blocks) |
| [Text Case and Cleanup](https://obsidian.md/plugins?id=text-format) | Change case, make camelCase or slugs, sort lines and remove duplicates, and repair text pasted out of a PDF, without touching code or URLs. | [text-format](https://github.com/perezamadorluisenrique-gif/text-format) |
| [Typography as You Type](https://obsidian.md/plugins?id=typography-as-you-type) | Curly quotes, dashes and ellipses as you type, kept out of code and maths, with Backspace to take one back. | [smart-typography-plugin](https://github.com/perezamadorluisenrique-gif/smart-typography-plugin) |
| [Section Numbering](https://obsidian.md/plugins?id=section-numbering) | Number headings as an outline (1, 1.1, 1.2) and keep every link to them working when they renumber. | [section-numbering](https://github.com/perezamadorluisenrique-gif/section-numbering) |
| [Spreadsheet to Table](https://obsidian.md/plugins?id=spreadsheet-to-table) | Paste cells from Excel or Google Sheets as a Markdown table with a real header, insert CSV files, and copy tables back out. | [spreadsheet-to-table](https://github.com/perezamadorluisenrique-gif/spreadsheet-to-table) |
| [Hybrid Line Numbers](https://obsidian.md/plugins?id=hybrid-line-numbers) | Relative and hybrid line numbers for Vim-style jumps, where a folded section counts as one line. | [hybrid-line-numbers](https://github.com/perezamadorluisenrique-gif/hybrid-line-numbers) |
| [List Item Callouts](https://obsidian.md/plugins?id=list-item-callouts) | Colour a single list item as a callout by starting it with a character such as `&`, `!` or `?`. | [list-item-callouts](https://github.com/perezamadorluisenrique-gif/list-item-callouts) |
| [Folder Counts](https://obsidian.md/plugins?id=folder-counts) | See how many notes or files each folder holds, right in the file explorer, with a vault total and folder exclusions. | [folder-counts](https://github.com/perezamadorluisenrique-gif/folder-counts) |
| [Note Reading Time](https://obsidian.md/plugins?id=note-reading-time) | Reading time of the current note or your selection in the status bar, optionally saved to a property. | [note-reading-time](https://github.com/perezamadorluisenrique-gif/note-reading-time) |
| [Task Rollover](https://obsidian.md/plugins?id=task-rollover) | Roll unfinished tasks from your last daily note into today's when it is created, with a real undo. | [task-rollover](https://github.com/perezamadorluisenrique-gif/task-rollover) |
| [Zoom Into Section](https://obsidian.md/plugins?id=zoom-into-section) | Zoom into a heading or list item to see only it and its contents, with a breadcrumb bar to climb back out. | [zoom-into-section](https://github.com/perezamadorluisenrique-gif/zoom-into-section) |
| [Link Title on Paste](https://obsidian.md/plugins?id=link-title-on-paste) | Paste a web address and get a Markdown link with the page's title, fetched in the background and undone in one step. | [link-title-on-paste](https://github.com/perezamadorluisenrique-gif/link-title-on-paste) |
| [Update Radar](https://obsidian.md/plugins?id=update-radar) | Checks your installed community plugins for updates in the background, shows what changed, and flags the ones that look abandoned. | [community-update-checker](https://github.com/perezamadorluisenrique-gif/community-update-checker) |
| [Dataview to Bases](https://obsidian.md/plugins?id=dataview-to-bases) | Convert Dataview queries into Bases blocks, and see which queries in your vault can be converted. | [dataview-to-bases](https://github.com/perezamadorluisenrique-gif/dataview-to-bases) |
| [Line Editing Commands](https://obsidian.md/plugins?id=line-editing-commands) | Duplicate, join, sort and reverse lines, insert blank lines and jump to a line number, with multi-cursor support. | [line-editing-commands](https://github.com/perezamadorluisenrique-gif/line-editing-commands) |
| [Note Mover Rules](https://obsidian.md/plugins?id=note-mover-rules) | Move notes into folders by ordered rules on tags, properties, titles and paths, with a preview before any bulk move. | [note-mover-rules](https://github.com/perezamadorluisenrique-gif/note-mover-rules) |
| [Tab History](https://obsidian.md/plugins?id=tab-history) | Keeps each tab's back and forward history across restarts, and adds commands to move, maximize and close tabs. | [tab-history](https://github.com/perezamadorluisenrique-gif/tab-history) |
| [URL Cards](https://obsidian.md/plugins?id=url-cards) | Shows web addresses as cards with title, description and image, and reads existing cardlink blocks. | [url-cards](https://github.com/perezamadorluisenrique-gif/url-cards) |
| [Vim Config](https://obsidian.md/plugins?id=vim-config) | Loads a vimrc-style file from your vault so your key mappings and editor commands are ready when vim mode starts. | [vim-config](https://github.com/perezamadorluisenrique-gif/vim-config) |
| [Task Archive](https://obsidian.md/plugins?id=task-archive) | Moves completed tasks, with their sub-items, into an archive section or note. | [task-archive](https://github.com/perezamadorluisenrique-gif/task-archive) |
| [Revisit Later](https://obsidian.md/plugins?id=revisit-later) | Link the current note into a future daily note, with a date typed in plain English, so it comes back when you want to review it. | [revisit-later](https://github.com/perezamadorluisenrique-gif/revisit-later) |
| [Explorer Colors Plus](https://obsidian.md/plugins?id=explorer-colors-plus) | Color files and folders in the file explorer, with a palette, cascading to children, and import from File Color. | [explorer-colors-plus](https://github.com/perezamadorluisenrique-gif/explorer-colors-plus) |
| [Book Lookup](https://obsidian.md/plugins?id=book-lookup) | Create book notes from Open Library or Google Books, with cover images, ISBN search and Book Search compatible templates. | [book-lookup](https://github.com/perezamadorluisenrique-gif/book-lookup) |
| [Web Search Menu](https://obsidian.md/plugins?id=web-search-menu) | Search the web for selected text or the note title from the right-click menu, with engines you define. | [web-search-menu](https://github.com/perezamadorluisenrique-gif/web-search-menu) |
| [Word Lookup](https://obsidian.md/plugins?id=word-lookup) | Look up any word in a sidebar dictionary with definitions, phonetics, synonyms and antonyms, or create a note for it. | [word-lookup](https://github.com/perezamadorluisenrique-gif/word-lookup) |
| [Quick Translate](https://obsidian.md/plugins?id=quick-translate) | Translate the selection or a whole note into another language with no account, keeping links, code and front matter untouched. | [quick-translate](https://github.com/perezamadorluisenrique-gif/quick-translate) |
| [Dice Rolls](https://obsidian.md/plugins?id=dice-rolls) | Inline dice rolls you click to reroll, in Live Preview and Reading view, with full dice notation, a roll dialog and a roll history. Reads Dice Roller notes. | [dice-rolls](https://github.com/perezamadorluisenrique-gif/dice-rolls) |
| [Claude Studio](https://obsidian.md/plugins?id=claude-studio) | Notion-style AI writing, chat and vault tools powered by your local Claude Code CLI. | [claude-studio](https://github.com/perezamadorluisenrique-gif/claude-studio) |
| [Emoji Search](https://obsidian.md/plugins?id=emoji-search) | Insert emojis from a searchable picker or by typing a :shortcode. | [emoji-search](https://github.com/perezamadorluisenrique-gif/emoji-search) |
| [Inline TOC](https://obsidian.md/plugins?id=inline-toc) | Show a live table of contents inside any note with a toc code block, or insert a plain Markdown one. | [inline-toc](https://github.com/perezamadorluisenrique-gif/inline-toc) |
| [Run Code Blocks](https://obsidian.md/plugins?id=run-code-blocks) | Adds a Run button to code blocks and shows the output right below, for JavaScript, Python, shell and more. | [run-code-blocks](https://github.com/perezamadorluisenrique-gif/run-code-blocks) |
| [Canvas Finder](https://obsidian.md/plugins?id=canvas-finder) | Fuzzy-search the cards and files on a canvas and jump straight to the match. | [canvas-finder](https://github.com/perezamadorluisenrique-gif/canvas-finder) |
| [Folder Index Notes](https://obsidian.md/plugins?id=folder-index-notes) | Keeps an index note in each folder up to date with links to the notes and subfolders inside it. | [folder-index-notes](https://github.com/perezamadorluisenrique-gif/folder-index-notes) |
| [Random Note Filters](https://obsidian.md/plugins?id=random-note-filters) | Open or link a random note from a folder, tag, property or the current search results. | [random-note-filters](https://github.com/perezamadorluisenrique-gif/random-note-filters) |
| [Split by Heading](https://obsidian.md/plugins?id=split-by-heading) | Split a note into one note per heading, with links back in the source. | [split-by-heading](https://github.com/perezamadorluisenrique-gif/split-by-heading) |

All of them are in the community directory: Settings -> Community plugins ->
Browse, then search for the name. Demos and install links for every one:
[the catalog](https://perezamadorluisenrique-gif.github.io/catalog/).

Follow new plugins and updates on X: [@luenpereza](https://x.com/luenpereza)
