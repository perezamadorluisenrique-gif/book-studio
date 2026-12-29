# Changelog

The release workflow uses the section named after the version being released
as the release description, so every version needs one. `npm version <x.y.z>`
renames the `Unreleased` heading below to that version.

## Unreleased

- Longform projects open as books. In Obsidian, right-click a project's index note and choose Create book from this Longform project (Create book from current folder does the same in its folder): the chapters follow the project's order, live. The web app opens a folder or .zip with a Longform project directly. The project itself is never changed.
- A note whose name is only a number, such as "19", keeps it as its chapter title.

## 0.12.1

- Obsidian: renaming or moving the book note, or a folder above it, no longer leaves the beta readers' comments and the preview choices behind.
- Opening a folder of notes keeps the `editions:` block and index terms with commas or "and" in them, and the downloaded copy writes them back.

## 0.12.0

- Fixed in the web app: after changing a book's title, its beta readers' comments and the choices made above the preview (theme, size, paper) seemed to be gone. They stay now, and the ones hidden by an earlier change of title come back when you open the book.
- The readers' copy ends with a small "Made with Book Studio" link. Untick it before making the copy to leave it out.
- Word copy: footnote numbers side by side are separated by a comma (⁶,⁸,¹⁴), as in the PDF and the EPUB.

## 0.11.0

- New Word tab: make a Word copy of the whole book for an editor who works in Word, with every chapter in order, its pictures and its footnotes. In Obsidian the notes a chapter embeds are written in their place. Free. Bringing the editor's tracked changes and comments back into each chapter is part of Book Studio Pro.
- Fixed in the web app: after changing the book's title, the preview said "No such file" until you pressed Rebuild.

## 0.10.0

- Footnotes are set clearly smaller than the text (12 pt text, 10 pt notes), with lines closer together, in the PDF and the EPUB, so a note is told from the text at a glance.
- Note calls side by side are separated: ⁶,⁸,¹⁴ instead of ⁶⁸¹⁴.
- `footnotes: page` prints a note called several times in a chapter once, on the page of its first call; later calls repeat its number. `footnotes: every-page` keeps the old way, the note again on every page that calls it.
- New: `footnotes: chapter` puts the notes at the end of each chapter, in the PDF and the EPUB.
- Fixed: in the contents of the styles with Roman chapter numbers, a long number (LXXXVIII) printed over the title.

## 0.9.0

- Beta readers without accounts or a server, free for one reader per book. The new Readers tab makes a copy of the book that opens in any browser; the reader comments on its sentences, on a computer or a phone, and sends back a small text file. You see each comment beside its sentence, also after you changed the text, and tick it off when done.
- A book note with `translation: "[[Other book]]"` now says that bilingual editions are part of Book Studio Pro, instead of ignoring the property.
- Web app: import a book from Notion. Export its page as Markdown & CSV with subpages and drop the .zip on the first screen: the chapters keep the order they have in Notion, headings over groups of chapters become parts, pictures and captions come along, and the codes in names and links are gone. A report names what was left out, and pages that look like working notes can stay out of the book.

## 0.8.0

- The interface now speaks nine languages: English, Spanish, German, French, Brazilian Portuguese, Russian, Simplified Chinese, Japanese and Korean. In Obsidian it follows Obsidian's language; in the web app it follows the browser, and you can pick one. The new translations have not been checked by native speakers. Messages about your files (the Problems tab and export errors) stay in English and Spanish as before.

## 0.7.3

- The "Learn more" button of the Pro tip opens the Book Studio Pro page in the shop.
- Fixed: the plugin did not load on iPhones with iOS older than 16.4.

## 0.7.2

- Citations and bibliography, free. Name a `.bib` or CSL-JSON file from Zotero or another reference manager in `bibliography:` (or add it in the web app, under Book: details), write `[@key]`, `[@key, p. 33]` or `@key` in your notes, and the PDF and the EPUB print the citation and the list of works cited. Three styles, in English and Spanish: APA 7, ISO 690 and Vancouver (`citation-style:`). A key that is not in the file shows in Problems.
- Importing Word, OpenDocument, RTF and Markdown keeps more: footnotes inside tables and text boxes, moved text, nested tables and simple formulas; text prints exactly as typed (dollar signs, web addresses, numbers, bold next to a comma); several title lines make one title. When chapters are only bold lines, the web app asks whether to split the book there.
- A title page before the first chapter goes to the front matter instead of becoming "Chapter One".
- Accents stored as separate marks, as Macs and some PDFs do, print correctly. Maths signs and plain Greek letters print outside formulas.
- The KDP check fails when the book has characters no bundled font can print, and names them.
- Web app: a book open in two tabs no longer loses what one of them wrote.
- New README opening with a short demo, and a clearer description.

## 0.7.1

- Display formulas (`$$…$$`) stay centred when text follows on the very next line; no blank line is needed after them.
- `\ggg`, `\lll` and `\ddagger` print in formulas.
- A Mermaid diagram with `%% landscape` on a line of its own prints turned a quarter turn in the PDF, so a large diagram can use the page's height.
- A PDF in the book (`![[Report.pdf]]`, or a PDF listed as a chapter) shows as a box with its file name and a note in Problems, instead of its raw bytes or being dropped.

## 0.7.0

- Links to a heading, `[[Note#Heading]]`, print as "Note > Heading", as in Obsidian, instead of only the note's name. In a table, a link alias after an escaped `\|` works too.
- Long web addresses break after a `/` or before punctuation, as style guides ask, so they no longer run past the margin of a paragraph, a list or a table cell. The EPUB lets them wrap too.
- Image widths written as in Obsidian (`![[map.png|300]]`, `![alt|300](map.png)`) are kept: the image takes the same share of the line as in Obsidian's reading view, in the PDF and the EPUB. Inside a table, the width no longer splits the cell.
- Task lists print with an empty or ticked box instead of a bullet, and the EPUB tells screen readers which tasks are done.
- `![[Note#^id]]` embeds the paragraph, list item or table marked with that block id, with its footnotes. A missing block gets a warning.
- Long lines in code blocks wrap at a space or punctuation instead of running off the page.
- The command-line tool, which cannot draw Mermaid diagrams, now says so for each diagram instead of printing the code silently.

## 0.6.0

- New **Easy reading** switch in the settings bar (and `easy-read: true` in the book note) for readers with dyslexia or low vision. One click sets the print PDF and the EPUB in Atkinson Hyperlegible, a typeface designed for legibility, with wider spacing between letters and words, line spacing of 1.5, a body of at least 12 pt, text ragged on the right without hyphens, paragraphs separated by space instead of indents, emphasis in bold instead of italics, and no small caps, capitals-only headings or drop caps. The EPUB keeps its accessibility metadata and passes EPUBCheck and Ace. It works over any free style and is free.

## 0.5.0

- Optional, static Pro tips in the studio and the web publish window. Turn them off with Show Pro tips.

## 0.4.1

- Cleaner code for the directory review: build scripts moved to scripts/, no !important or :has in the styles.

## 0.4.0

- Hardcover cover sheets now match KDP's own cover calculator for every hardcover size, paper and page count: the spine is 4.8 mm thicker than before (the case), the boards are 5 mm wider and 6 mm taller than the trim, and the barcode box sits 0.25 in from the hinge as in KDP's template. The cover no longer asks you to check its size in KDP's calculator.
- The site build also checks each sample's paperback and hardcover cover PDF (one page, KDP's size, fonts embedded), and the interior's bleed box when bleed is on.
- Footnotes: wikilinks, formulas and highlights inside a note print as text, inline notes ^[...] may hold links, and a %% in a code span or a Mermaid comment in a callout no longer hides the rest of the chapter (its footnotes included). A footnote on a chapter title gets a warning. With footnotes: page, every note prints at the foot of its page.
- Tables: a cell never runs into the next one. Each column gets at least its longest word, a table too wide for the page is set a little smaller, and as a last resort a word too long for its column breaks.
- New book offers five ready-made templates: novel, memoir, non-fiction, poetry and workbook.
- Every EPUB, free too, carries the schema.org accessibility metadata.
- Ruled lines from Word and Google Docs become scene breaks.

## 0.3.0

- Mermaid diagrams: a ```mermaid block prints as a figure in the PDF and the EPUB (black-and-white theme, scaled to the text block, 300 ppi or more), with `accTitle`/`accDescr` as its description. A diagram Mermaid can't read stays as code with its message in Problems. Obsidian uses its own Mermaid; the web app downloads it only for books that have diagrams and caches it then for offline use.
- Formulas: `$…$` and `$$…$$` are typeset in print and in the EPUB.
- Callouts with no title show their type ("Quote") as a bold title, as in Obsidian; EPUB images keep their EXIF orientation.
- Chapter openers with a picture (`chapter-image`), hardcover interiors and cover sheets, the four remaining KDP trim sizes, a style editor, four more free styles with vector ornaments and an ebook preview.

## 0.2.0

- Free: unlimited books, every trim size, the full wraparound cover with barcode space, footnotes at the page foot and the KDP checks.
- Better pages: a page builder that searches each chapter for full, even pages, balanced facing pages, optical margins, no hyphen ladders or runts, per-language hyphenation and Spanish typography.
- Faster layout: paginating is cached and runs off the main thread in the web app.
- Cover editor with templates, back cover, barcode and cover exports.
- Import a Word, ODT or RTF manuscript with a word-count check, and export the book back to Word.
- Portrait photos that carry an EXIF orientation tag now keep their orientation in the PDF instead of turning sideways.
- Callout paragraphs after the first are set flush left, without a first-line indent.
- Checkboxes are 24 px on touch screens and narrow windows.
- Book notes can use Spanish section headings: `## Preliminares`, `## Capítulos`, `## Parte final` or `## Apéndices`.
- Web app: guides for KDP authors in English and Spanish, sample books and downloadable sample PDFs, EPUBs and sources.

## 0.1.3

- `![[Report.pdf]]` and other embeds that aren't notes or images are left out with a warning, instead of printing the file's raw bytes as text.
- Footnotes in an embedded note now reach the book, numbered apart from the host note's.
- Editing an embedded note refreshes the preview.
- Exporting right after an edit includes that edit.
- The settings appear in Obsidian's settings search (Obsidian 1.13 and later).
- The PDF and EPUB name the real Book Studio version as their producer.

## 0.1.2

- Remove the runtime script injection and dynamic code from the bundle: JSZip's setimmediate and lie polyfills are replaced by native Promise and a timer-based setImmediate.

## 0.1.1

- The studio no longer shows an *Accessibility report* button or an *Accessibility* tab, which belong to a later edition and did nothing in this one.

## 0.1.0

First release.

- A note with `book: true` is the book: it lists the chapters, in order, as links under *Front matter*, *Chapters* and *Back matter*, with parts as subheadings.
- Print PDF for Amazon KDP at 6" × 9": Knuth–Plass line breaking, hyphenation, smart quotes, embedded fonts, chapters on right-hand pages and an inside margin that grows with the page count. The spine width is reported for your cover designer.
- EPUB 3 export that passes EPUBCheck.
- Classic and Modern themes, title and copyright pages, dedication, epigraph and table of contents.
- Live paged preview that rebuilds as you type, and a Problems tab.
- *Create book from current folder* writes a book note for a folder of chapters.
- Works on desktop and mobile. No network requests.
