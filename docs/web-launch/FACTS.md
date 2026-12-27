# Facts the guides may state (checked 2026-11-02)

Every number on the guide pages comes from this file. When a fact changes, change it here and in the pages that use it (`grep -rn` the number in `site/`).

## Amazon KDP paperback rules

Source: KDP Help, "Set trim size, bleed, and margins", https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6 (fetched 2026-11-02).

- Standard paperback trims (inches): 5 × 8; 5.06 × 7.81; 5.25 × 8; 5.5 × 8.5; 6 × 9; 6.14 × 9.21; 6.69 × 9.61; 7 × 10; 7.44 × 9.69; 7.5 × 9.25; 8 × 10; 8.25 × 6; 8.25 × 8.25; 8.5 × 8.5; 8.5 × 11; 8.27 × 11.69 (A4).
- Bleed: 0.125 in (3.2 mm) on top, bottom and outside edges. Page size with bleed = trim width + 0.125 in, trim height + 0.25 in (6 × 9 becomes 6.125 × 9.25).
- Inside (gutter) margin by page count: 24–150 pages 0.375 in (9.6 mm); 151–300 0.5 in (12.7 mm); 301–500 0.625 in (15.9 mm); 501–700 0.75 in (19.1 mm); 701–828 0.875 in (22.3 mm).
- Outside, top and bottom margins: at least 0.25 in (6.4 mm) without bleed, 0.375 in (9.6 mm) with bleed.
- Page count, black ink on white paper: 24–828 for most trims (8.25 × 6 and 8.25 × 8.25: 24–800; 8.5 × 8.5 and 8.5 × 11: 24–590; 8.27 × 11.69: 24–780). Cream paper: 24–776 for most trims. Standard colour: 72–600.
- KDP accepts a print-ready PDF for the interior; fonts must be embedded.

## Book Studio, as deployed at the time of writing (free web app and Obsidian plugin 0.1.3)

- Free, MIT licensed, by Siulved54 (publisher name on samples: Hidden Problems Lab). Web app: https://perezamadorluisenrique-gif.github.io/book-studio/ . Obsidian plugin: https://obsidian.md/plugins?id=book-studio . Source: https://github.com/perezamadorluisenrique-gif/book-studio .
- Runs entirely in the browser (or in Obsidian, desktop and mobile). Nothing is uploaded; no account, no cookies, no analytics. The web app keeps settings in the browser's local storage.
- Input: a folder of Markdown notes (for example an Obsidian vault). One "book note" with `book: true` in its front matter lists the chapters as `[[links]]` under headings `## Front matter`, `## Chapters`, `## Back matter` (Spanish headings also work: `## Preliminares`, `## Capítulos`, `## Parte final`). `### Part …` headings make part pages. Its properties hold title, author, language, publisher, ISBNs, copyright, dedication, epigraph, cover, theme, trim.
- Opening a folder: Chrome and Edge use the folder picker and can reopen the last folder; other browsers choose a folder through the file dialog. Exports download as files.
- Output: a print-ready PDF interior and an EPUB 3. Exported EPUBs pass W3C EPUBCheck 5.2.1 with no errors or warnings (both sample books, checked on every site build). Every sample PDF passes Book Studio's own KDP check (page box = trim, inside margin for the page count, all fonts embedded, 24–828 pages) on every build.
- Typesetting: Knuth–Plass line breaking (the algorithm TeX uses), hyphenation in English (US and UK), Spanish, French, German, Italian and Portuguese, smart quotes and dashes, widows and orphans avoided, drop caps, ornamental scene breaks, chapter openers, part pages, running heads, chapters that open on a right-hand page.
- KDP specifics: inside margin grows with page count to KDP's minimum; optional bleed; embedded fonts; pads to KDP's 24-page minimum; reports the spine width for the cover designer.
- Front and back matter built for you: half title, title page, copyright page (ISBN, edition, publisher), dedication, epigraph, table of contents, "Also by" page, footnotes collected as endnotes ("Notes").
- EPUB: semantic XHTML, navigable table of contents and landmarks, embedded fonts, cover, the book's language on every page, image descriptions from the Markdown alt text. An accessibility check flags images without a description.
- Writing in the web app (since book-studio #17–#19): "My books" keeps books in this browser only (IndexedDB), so clearing the site's data deletes them; a chapter editor that saves about half a second after the last key; a chapter list (front matter, chapters, back matter) reordered by dragging or with Alt+↑/↓; a book-details form (title, author, language, ISBN with check digit, keywords limited to seven, description, copyright, dedication, epigraph) and a JPG or PNG front cover. The interface is in English and Spanish.
- Importing a manuscript (web app, free, nothing uploaded): a `.md`, `.txt`, Word `.docx`, LibreOffice `.odt` or basic `.rtf` file, or pasted text, becomes a new book. Chapters start at `#` headings, at `##` when the text has a single `#` title, or at lines such as "Chapter 3" / "Capítulo 3". From Word and LibreOffice it keeps headings, bold, italic, small caps, strike-through, superscript and subscript, lists, quotes, tables, text boxes (as quotes), centered and right-aligned paragraphs, footnotes, links, page breaks and PNG/JPG pictures with their alt text. RTF keeps text, bold and italic, headings by style, lists, tables, footnotes and links, but not pictures. It recognises dedication, introduction, parts, acknowledgments and "about the author" by title, turns scene separators (`***`, `~`, two empty paragraphs) into scene breaks, keeps verse lines and tidies double spaces. It leaves out equations, comments and the table of contents. A report counts the words in the file and in the book and lists any paragraph that did not make it. Tracked changes are accepted. The book can go back out as a Word `.docx` ("Download as Word"; styles for headings, quotes, lists, tables, footnotes, links and pictures). Old `.doc` files are not read (save as .docx); the limit is 40 MB. Tested with 30 files from python-docx, pandoc, LibreOffice and hand-written XML shaped like Google Docs exports; not yet with a file saved by Word itself or a real Google Docs download.
- Importing from Notion (web app, free, December 2026): the .zip of ··· → Export → Markdown & CSV with Include subpages (https://www.notion.com/help/export-your-content), dropped on the first screen or chosen in "Import a manuscript". Chapters follow the order of the subpage links; headings over groups of links become parts; a database's pages follow its .csv, and numbered titles count up; one long page is split at its headings; a .zip inside the .zip is opened. Callouts become quotes; page icons, properties and the ids in names are dropped. The report names databases without text and subpages missing from the file; pages that look like notes (characters, research…) can be left out. HTML exports are refused with an explanation. Checked with six real exports in HTML turned into Markdown by a script (103 pages, no line lost) and with files written to Notion's format; not yet with a real Markdown export.
- Publish checklist (web app, free; not the Pro preflight): the book's title, author, language, description, a cover image, no empty chapters, an empty Problems tab and no picture without a description are required; keywords and an ISBN are tips (KDP can give a free ISBN). It shows the page count and the spine estimate, and the steps to take on KDP.
- Default copyright line when the book gives none: "Copyright © year author. All rights reserved.", or in Spanish "Todos los derechos reservados." for books whose language is Spanish.
- Live paged preview (facing pages, zoom), and a Problems tab listing broken links and missing images with the note and line.
- Free plan (since book-studio #11; widened in November 2026): all sixteen KDP trims, the Classic, Modern, Elegant, Non-fiction, Large Print, Literary, Minimal, Memoir and Textbook themes, footnotes at the page foot, the full wraparound cover (spine width, bleed, barcode area), the KDP preflight with a report, the KDP metadata sheet, print PDF and EPUB, unlimited books, no time limit. Free designs print with no watermark; a genre theme exported without a key carries a SAMPLE watermark. Everything in this line stays free for good (`FREE_SINCE_2026_11` in `tests/entitlements.test.ts`).
- Book Studio supports all 16 of KDP's trims. The four added in November 2026 (T5.3) are 8.25 × 6, 8.25 × 8.25, 8.5 × 8.5 and 8.27 × 11.69 (A4), with the page limits in `site/tools/data/kdp-figures.json` (read from KDP's help on 2026-11-11): up to 800, 800, 590 and 780 pages on white paper. KDP's own help names the list; each trim's page limit is `maxPages` in `src/engine/trims.ts`. A review warning (`line-length`) fires when body lines average more than 80 characters.
- Book Studio Pro (one-time purchase; sale page https://plugins.bolsterfy.com/plugins/book-studio-pro, linked with `?ref=guide-<page>` by the `pro:` scheme): the genre themes (Thriller, Romance, Fantasy), a back-of-book index, several editions in one export, box sets, the accessible-EPUB pack (accessibility metadata, image-description audit, conformance claim and report). Source: `PRO_FEATURES` in `src/engine/entitlements.ts`. Say "Pro adds …" once per page; never a price; never call anything that is free today a Pro feature.
- Citations and bibliography (free, plugin and web app, December 2026): Pandoc-style `[@key]` from a `.bib` (BibTeX/BibLaTeX) or CSL-JSON file; three styles, APA 7, ISO 690 (author-date) and Vancouver, with English and Spanish wording; the list holds only the works cited unless `nocite` asks for more. Limits to state: no other styles and no CSL style files, English wording for other languages, the Word export keeps `[@key]` as typed, and clickable citations in the PDF only with `pdf-links: true`. The styles are tested against examples published by APA, ISO 690 guides and the NLM; never say "official" or "certified".

## First-book guide (2026-11-10)

After a Word, Markdown or text file is dropped on the first screen, a four-step guide (upload, style, details, download) runs over the writing screen. It is free and ends with "Skip" or "Finish". A 60,000-word, 30-chapter Word file goes to a KDP-valid PDF in 4 clicks and about 6 seconds on a development machine (e2e "first-book guide"); say "minutes", not seconds, on the pages.

## Landing pages (2026-11-10)

`/es/` and `/en/` are sales pages built by `scripts/site.mjs` from `site/<lang>/index.md`. Their comparison table uses only the facts above; where this file has no fact about a competitor (cover, Spanish), it says "Its site doesn't say". Their before/after picture (also on the app's first screen) is a real `.docx`, opened in LibreOffice, next to the first two pages Book Studio makes from that same file with no changes (`npm run landing-shots`, needs `soffice`). Say LibreOffice, not Word, about the left picture. Never claim "editorial quality" or "same as Vellum".

## Sample books on the site

| Id | Book | Language | Trim | Theme | Download paths (scheme) |
|---|---|---|---|---|---|
| `oz` | L. Frank Baum, *The Wonderful Wizard of Oz* (1900) | en | 6 × 9 | Classic | `download:oz/pdf`, `download:oz/epub`, `download:oz/zip` |
| `leyendas` | Gustavo Adolfo Bécquer, *Leyendas y rimas* (6 legends + the Rimas, 1912 text, Project Gutenberg #53552) | es | 6 × 9 | Modern | `download:leyendas/pdf`, `download:leyendas/epub`, `download:leyendas/zip` |

The app opens Oz by default; `app:?sample=leyendas` opens the Spanish one.

## Other tools (prices from the vendors' own pages unless noted; checked 2026-11-02)

- **Vellum** (https://vellum.pub/): Mac only (macOS 13 or newer). Vellum Press 249.99 USD one-time for ebooks and paperbacks; Vellum Ebooks 199.99 USD (tax not included). Free to download and try; pay to generate. EPUB 3 and EPUB 2, print PDF (PDF/X-1a), 24 trim sizes, large print, polished styles. Strengths: design polish, ebook and print kept in sync.
- **Atticus** (https://www.atticus.io/): 147 USD one-time (per Kindlepreneur, whose founder co-created Atticus: https://kindlepreneur.com/atticus-review/). Runs in the browser and as an installable app on Windows, Mac, Linux and Chromebook; works offline after login but needs a connection to export and log in. Exports EPUB, print PDF and DOCX. Strengths: built-in editor, templates, cross-platform.
- **Kindle Create** (https://www.amazon.com/kindlecreate): free from Amazon, Windows and Mac. Imports a DOC/DOCX manuscript (PDF only for Print Replica ebooks). Produces a KPF file that you upload to KDP; the KPF is only for publishing on KDP (https://kdp.amazon.com/en_US/help/topic/GMUKXSTBCN6F2TGM). Can prepare an ebook and a paperback from one manuscript. Tables, lists and footnotes cannot be edited inside it.
- Honest limits of Book Studio to state in the comparison: no full word processor (the web app has a simple chapter editor: no comments, no track changes, no tables; the Obsidian plugin writes in Obsidian itself); a simple cover designer (8 free templates, layers, no photo-editing); it builds the full cover sheet and reports the spine width; fewer themes than Vellum; it is a young project by one developer.

## Cover numbers (checked 2026-11-10 against KDP's Paperback cover help page)
- Spine per page: 0.002252 in (white paper, and standard colour), 0.0025 in (cream), 0.002347 in (premium colour). Bleed 0.125 in. Spine text from 79 pages (80 in KDP's Cover Creator), 0.0625 in from the spine edge.
- KDP asks for text 0.125 in inside the trim and borders 0.25 in inside; Book Studio keeps text 0.25 in inside.
- The 2 in × 1.2 in barcode box is the size of KDP's cover template; the help page does not state it. Say "the barcode area KDP reserves", not that KDP requires those numbers.

## Free KDP tools (2026-11-11)

Seven calculators under `/en/tools/` and `/es/herramientas/` (spine, cover size with PDF/PNG template, printing cost and royalty, margins, trim chooser, ISBN and barcode, words to pages). Code in `site/tools/src/`, pages in `site/tools/<lang>/`, bundled into `tools/tools.js` by `scripts/site.mjs`. Their numbers live only in `site/tools/data/kdp-figures.json` with the date read from KDP's four help pages (Amazon.com, USD); a test fails when that date is over 180 days old: re-read the pages and update the file. The tool pages show that date. Printing cost and royalty are Amazon.com only. The barcode box on the template is a guide: KDP's help does not publish its size. Genre lists in the trim chooser are editorial, not KDP rules. Links carry `?trim=…&paper=…` into the app (`src/project/start-link.ts`); pages cannot be passed, they come from the text.

Each tool page ends with the block "Do the whole book with Book Studio" (`wholeBook()` in `tools/site.mjs`): one button to the free web app with `?ref=kdp-tools` (the app ignores the parameter). It never links to Pro and the "Typeset with Book Studio" signature is not approved, so there is none.

## Ebook preview (2026-11-16)

The Ebook tab shows the book's own EPUB files (the same ones that are exported) in three frames: e-ink 6 in, phone and tablet, with three reader text sizes, dark mode and page turning. It is an approximation: each ebook reader draws the book its own way. The note "Approximate view: each ebook reader draws the book its own way." is fixed on the tab. Never write "this is how it will look on your Kindle". The view is not tested in a real reader.


## Cover designer and new guides (2026-11-29)

The web app has a cover designer: 8 free templates (12 more are Pro), generative backgrounds, text and image layers, undo, snapping, back-cover photo, export to PDF (KDP), JPG (ebook) and PNG (social). It is simple, with no photo editing. Warnings fire for text outside the safe zone and for images with too few pixels. Hardcover sheets use a 15 mm wrap and a 10 mm hinge; their total size, spine (paperback spine plus 4.8 mm), boards (trim plus 5 mm across, 6 mm up and down) and barcode place were measured against KDP's cover calculator on 2026-11-30 (`tests/fixtures/kdp-cover-calculator.json`, re-read with `node scripts/kdp-calculator.mjs`). Guides added: `free-vellum-alternative`, `word-to-kdp-book`, `make-a-kdp-cover` (en) and their Spanish pairs. Never claim "no cover designer" again.
- Template page `book-templates` / `plantillas-libro-kdp`: links carry `?start=import&trim=..&theme=..` (free themes only, `src/project/start-link.ts`).
