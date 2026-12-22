// What an outside reader found wrong in the first version. The expected texts follow the rules of each style
// (APA 7 sections 5.15, 6.17, 9.27 and 10.1-10.2; ISO 690 has no fixed label for an article number) and are not
// copied from a published example.
import { describe, expect, it } from "vitest";
import { loadBook } from "../../src/engine/book";
import { parseBibtex, processCitations, writtenKey, parseBracket, type CitationStyle, type CiteLang } from "../../src/engine/citations";
import { inlineText } from "../../src/engine/model";
import { memVault } from "../helpers/memVault";
import { show } from "./check";

const entry = (bib: string, style: CitationStyle = "apa", lang: CiteLang = "en") => show(processCitations([], parseBibtex(bib), { style, lang, nocite: ["*"] }).entries[0].runs);
const items = (raw: string) => parseBracket(raw)!.items.map((i) => [i.prefix, i.key, i.suffix]);

describe("citations, after the outside review", () => {
  it("reads a comma or a space between two works as a semicolon", () => {
    expect(items("[@a, @b]")).toEqual([["", "a", ""], ["", "b", ""]]);
    expect(items("[@a @b @c]")).toEqual([["", "a", ""], ["", "b", ""], ["", "c", ""]]);
    expect(items("[cf. @a1, p. 3, y @a3, p. 9]")).toEqual([["cf.", "a1", "p. 3"], ["y", "a3", "p. 9"]]);
    expect(items("[@a, p. 3; see -@b, pp. 1, 4]")).toEqual([["", "a", "p. 3"], ["see", "b", "pp. 1, 4"]]);
    expect(items("[@a, mail me at x@y.org]").length).toBe(1);
  });

  it("keeps the capitals of a file that doesn't mark its names, and lowers them in one that does", () => {
    expect(entry("@book{k, author={Melo, A.}, title={A History of New York City}, year=2017}")).toContain("*A History of New York City*");
    expect(entry("@book{k, author={Melo, A.}, title={A History of {New York City}}, year=2017}")).toContain("*A history of New York City*");
  });

  it("prints where an unpublished work or a preprint can be found", () => {
    const vaswani = "@misc{k, author={Vaswani, A.}, title={Attention}, year=2017, eprint={1706.03762}, archivePrefix={arXiv}}";
    expect(entry(vaswani)).toBe("Vaswani, A. (2017). *Attention* (arXiv:1706.03762). arXiv. https://arxiv.org/abs/1706.03762");
    for (const style of ["iso690", "vancouver"] as const) expect(entry(vaswani, style)).toContain("https://arxiv.org/abs/1706.03762");
    expect(entry("@misc{k, author={Roe, A.}, title={On the tides}, year=2018, howpublished={Unpublished manuscript}}")).toBe("Roe, A. (2018). *On the tides* [Unpublished manuscript].");
    expect(entry("@misc{k, author={Roe, A.}, title={On the tides}, year=2018, howpublished={Tide Office}}")).toBe("Roe, A. (2018). *On the tides*. Tide Office.");
  });

  it("calls an article number by its name", () => {
    const at = (more: string) => `@article{k, author={Roe, A.}, title={Tides}, journal={PLoS Medicine}, volume=2, number=8, year=2005, ${more}}`;
    expect(entry(at("pages={e124}"))).toBe("Roe, A. (2005). Tides. *PLoS Medicine, 2*(8), Article e124.");
    expect(entry(at("pages={645112}"), "apa", "es")).toBe("Roe, A. (2005). Tides. *PLoS Medicine, 2*(8), Artículo 645112.");
    expect(entry(at("eid={77}"))).toContain("Article 77");
    expect(entry(at("pages={e124}"), "iso690", "es")).toContain("art. e124");
    expect(entry(at("pages={1204}"))).toContain("(8), 1204.");
  });

  it("puts the translator and the edition in one parenthesis, and capitals on the words of a title used as author", () => {
    expect(entry("@book{k, author={Piaget, J. and Inhelder, B.}, title={The psychology of the child}, translator={Weaver, H.}, edition={2}, publisher={Basic Books}, year=1969}")).toBe("Piaget, J., & Inhelder, B. (1969). *The psychology of the child* (H. Weaver, Trans.; 2nd ed.). Basic Books.");
    const { refs, problems } = parseBibtex("@book{un, title={Anonymous tales of the sea}, year=1900}");
    expect(show(processCitations([parseBracket("[@un]")!], { refs, problems }, { style: "apa", lang: "en", nocite: [] }).groups[0])).toBe("(*Anonymous Tales of the Sea*, 1900)");
  });

  it("warns when two files give the same key to different works", async () => {
    const one = "@book{dup, author={Primero, A.}, title={Uno}, year=2010}\n@book{same, author={B, C.}, title={Igual}, year=2011}";
    const two = "@book{dup, author={Segundo, A.}, title={Dos}, year=2012}\n@book{same, author={B, C.}, title={{Igual}}, year=2011}";
    const book = await loadBook(memVault({ "B.md": "---\nbook: true\ntitle: T\nauthor: A\nbibliography: [a.bib, b.bib]\n---\n1. [[Uno]]\n", "Uno.md": "# Uno\n\nSí [@dup, @same].\n", "a.bib": one, "b.bib": two }), "B.md");
    expect(book.warnings.map((w) => w.message)).toEqual(["b.bib: dup already names another work in a.bib, and that one is used. Give each work its own key."]);
    expect(book.chapters[0].blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.inlines) : ""))).toEqual(["Sí (B, 2011; Primero, 2010)."]);
  });

  it("writes any key so that it can be read back", () => {
    for (const key of ["roe2020", "http://zotero.org/users/123/items/ABCD1234", "a.b.", "x(1)"]) expect(parseBracket(`[@${writtenKey(key)}, p. 2]`)?.items.map((i) => i.key)).toEqual([key]);
  });
});
