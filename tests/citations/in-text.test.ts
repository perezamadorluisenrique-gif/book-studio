// Citations in the text. Published forms: OWL = Purdue OWL, "In-Text Citations: Author/Authors"
// (https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/in_text_citations_author_authors.html);
// the rest follow the rule named beside them.
import { describe, expect, it } from "vitest";
import { joinSplitCitations, parseBibtex, processCitations, replaceCitations, type CitationStyle, type CiteGroup, type CiteLang } from "../../src/engine/citations";
import { show } from "./check";

const BOOKS = `
@book{wegener, author={Wegener, Duane T. and Petty, Richard E.}, date={1994}, title={Mood management}}
@article{kernis, author={Kernis, M. H. and Cornell, D. P. and Sun, C. R. and Berry, A. and Harlow, T.}, date={1993}, title={There's more to self-esteem}, journaltitle={JPSP}}
@online{using, title={Using Citations}, date={2001}, url={https://example.org}}
@article{report, title={{Reading in Schools}: a survey}, date={2003}, journaltitle={Teachers}}
@book{berndt81a, author={Berndt, T. J.}, date={1981}, title={Age changes}}
@book{berndt81b, author={Berndt, T. J.}, date={1981}, title={Effects of friendship}}
@book{berndt99, author={Berndt, T. J.}, date={1999}, title={Friends' influence}}
@book{ejohnson, author={Johnson, E.}, date={2001}, title={One}}
@book{ljohnson, author={Johnson, L.}, date={1998}, title={Two}}
@book{nodate, author={Harris, Ann}, title={No date}}
@book{chomsky, author={Chomsky, Noam}, date={2013}, title={Lang}}
@book{nunez, author={Núñez, Ana}, date={2010}, title={Uno}}
@book{nzoe, author={Nz\\'e, Ana}, date={2010}, title={Dos}}
@book{iglesias, author={Vidal, Eva and Iglesias, Luis}, date={2015}, title={Tres}}
@legislation{ley, title={Ley 84 de 1873. Código civil}, date={1873}}
@book{kapoorA, author={Kapoor, A. and Bloom, B. and Montez, C. and Warner, D. and White, E.}, date={2017}, title={A}}
@book{kapoorB, author={Kapoor, A. and Bloom, B. and Zucker, C. and Hill, D. and White, E.}, date={2017}, title={B}}
@book{freud, author={Freud, Sigmund}, date={2010}, origdate={1900}, title={Dreams}}
`;
const library = parseBibtex(BOOKS);

/** A whole text, with its citations replaced. */
function cite(text: string, style: CitationStyle = "apa", lang: CiteLang = "en"): string {
  const groups: CiteGroup[] = [];
  const marked = replaceCitations(text, (g) => `\u0001${groups.push(g) - 1}\u0002`);
  const done = processCitations(groups, library, { style, lang });
  // eslint-disable-next-line no-control-regex -- the marks are the test's own
  return marked.replace(/\u0001(\d+)\u0002/g, (_m, n: string) => show(done.groups[Number(n)]));
}

describe("APA in the text", () => {
  it.each([
    ["OWL, two authors", "Research by @wegener showed", "Research by Wegener and Petty (1994) showed"],
    ["OWL, two authors", "[@wegener]", "(Wegener & Petty, 1994)"],
    ["OWL, three or more", "[@kernis]", "(Kernis et al., 1993)"],
    ["OWL, three or more", "@kernis suggested…", "Kernis et al. (1993) suggested…"],
    ["OWL, no author: OWL prints “Using Citations” in quotation marks; APA 7, 8.14, italic when the entry is italic", "[@using]", "(*Using Citations*, 2001)"],
    ["APA 7, 8.14, an article: quotation marks, short title", "[@report]", "(“Reading in Schools,” 2003)"],
    ["OWL, two works in one pair of brackets, in the order of the list", "[@wegener; @berndt99]", "(Berndt, 1999; Wegener & Petty, 1994)"],
    ["OWL, same surname", "[@ejohnson; @ljohnson]", "(E. Johnson, 2001; L. Johnson, 1998)"],
    ["OWL, same author and year", "Research by @berndt81a and [@berndt81b]", "Research by Berndt (1981a) and (Berndt, 1981b)"],
    ["APA 7, 8.19, one author, several years", "[@berndt81a; @berndt81b; @berndt99]", "(Berndt, 1981a, 1981b, 1999)"],
    ["no date", "[@nodate]", "(Harris, n.d.)"],
    ["page", "[@chomsky, p. 33]", "(Chomsky, 2013, p. 33)"],
    ["a bare number is a page", "[@chomsky, 33-35]", "(Chomsky, 2013, pp. 33–35)"],
    ["words before and after", "[see @chomsky, chap. 2, for more]", "(see Chomsky, 2013, chap. 2, for more)"],
    ["the author is in the sentence already", "Chomsky [-@chomsky, p. 3] says", "Chomsky (2013, p. 3) says"],
    ["narrative with a page", "@chomsky [p. 33] says", "Chomsky (2013, p. 33) says"],
    ["brackets that are not a page stay", "@chomsky [sic] says", "Chomsky (2013) [sic] says"],
    ["republished", "[@freud]", "(Freud, 1900/2010)"],
    ["APA 7, 8.18: as many names as tell the works apart", "[@kapoorA; @kapoorB]", "(Kapoor, Bloom, Montez, et al., 2017; Kapoor, Bloom, Zucker, et al., 2017)"],
  ])("%s", (_why, text, out) => {
    expect(cite(text)).toBe(out);
  });
  it.each([
    ["y", "[@wegener]", "(Wegener y Petty, 1994)"],
    ["e before an i sound", "[@iglesias]", "(Vidal e Iglesias, 2015)"],
    ["s. f.", "[@nodate]", "(Harris, s. f.)"],
    ["a law by its short name", "[@ley]", "(Ley 84, 1873)"],
    ["a law in the sentence", "La @ley dice", "La Ley 84 (1873) dice"],
    ["véase", "[véase @chomsky, cap. 2]", "(véase Chomsky, 2013, cap. 2)"],
  ])("in Spanish: %s", (_why, text, out) => {
    expect(cite(text, "apa", "es")).toBe(out);
  });
});

describe("ISO 690 in the text", () => {
  it.each([
    ["[@chomsky]", "(Chomsky 2013)"],
    ["[@chomsky, p. 80]", "(Chomsky 2013, p. 80)"],
    ["[@wegener]", "(Wegener y Petty 1994)"],
    ["[@kernis]", "(Kernis et al. 1993)"],
    ["según @chomsky", "según Chomsky (2013)"],
  ])("%s", (text, out) => {
    expect(cite(text, "iso690", "es")).toBe(out);
  });
});

describe("Vancouver in the text", () => {
  it("numbers by order of appearance, and a repeated work keeps its number", () => {
    expect(cite("One [@wegener]. Two [@chomsky]. One again [@wegener].", "vancouver")).toBe("One (1). Two (2). One again (1).");
  });
  it("shortens a run of three or more", () => {
    expect(cite("[@wegener] [@kernis] [@chomsky] [@nodate; @chomsky; @kernis; @wegener] [@kernis; @wegener]", "vancouver")).toBe("(1) (2) (3) (1-4) (1,2)");
  });
  it("puts the page after the number", () => {
    expect(cite("[@chomsky, p. 3]", "vancouver")).toBe("(1, p. 3)");
  });
  it("names the author in the sentence", () => {
    expect(cite("@kernis said", "vancouver")).toBe("Kernis et al. (1) said");
  });
});

describe("what is and is not a citation", () => {
  it.each([
    "write to ana@chomsky.org",
    "https://social.example/@chomsky",
    "[a link](https://x.org/@chomsky)",
    "\\@chomsky",
    "[^note]",
    "an @ alone",
    "[no key here]",
  ])("leaves alone: %s", (text) => {
    expect(cite(text)).toBe(text);
  });
  it("keeps the full stop out of the key", () => {
    expect(cite("said @chomsky.")).toBe("said Chomsky (2013).");
  });
  it("accepts any key in braces", () => {
    expect(cite("[@{chomsky}]")).toBe("(Chomsky, 2013)");
  });
  it("marks a key that is not in the file, and leaves a handle in the text as it was", () => {
    expect(cite("[@lost] [see @lost, p. 3; @chomsky]")).toBe("[@lost?] (see @lost?, p. 3; Chomsky, 2013)");
    expect(cite("thanks to @someone")).toBe("thanks to @someone");
  });
  it("puts a citation written over two lines on one, without losing a line", () => {
    expect(joinSplitCitations("As shown [see", "@chomsky, p. 3] here.")).toEqual(["As shown [see @chomsky, p. 3]", "here."]);
    expect(joinSplitCitations("As shown [see", "@chomsky, p. 3]")).toEqual(["As shown", "[see @chomsky, p. 3]"]);
    expect(joinSplitCitations("A [plain", "bracket] here")).toBeNull();
  });
});

describe("the bibliography", () => {
  const keys = (lang: CiteLang, nocite: string[], text = "") => {
    const groups: CiteGroup[] = [];
    replaceCitations(text, (g) => (groups.push(g), ""));
    return processCitations(groups, library, { style: "apa", lang, nocite });
  };
  it("lists only what is cited", () => {
    expect(keys("en", [], "[@wegener; @chomsky]").entries.map((e) => e.key)).toEqual(["chomsky", "wegener"]);
  });
  it("adds the works of nocite, and says which it can't find", () => {
    const r = keys("en", ["chomsky", "lost"]);
    expect(r.entries.map((e) => e.key)).toEqual(["chomsky"]);
    expect(r.missing).toEqual([{ group: -1, key: "lost" }]);
    expect(keys("en", ["*"]).entries).toHaveLength(library.refs.size);
  });
  it("puts ñ after n in Spanish", () => {
    expect(keys("es", ["nunez", "nzoe"]).entries.map((e) => e.key)).toEqual(["nunez", "nzoe"]);
    const enye = parseBibtex("@book{b, author={Peña, A.}, title={X}, date={2001}}\n@book{a, author={Penzo, A.}, title={X}, date={2001}}");
    expect(processCitations([], enye, { style: "apa", lang: "es", nocite: ["*"] }).entries.map((e) => e.key)).toEqual(["a", "b"]);
    expect(processCitations([], enye, { style: "apa", lang: "en", nocite: ["*"] }).entries.map((e) => e.key)).toEqual(["b", "a"]);
  });
  it("skips the article when a title opens the entry", () => {
    const l = parseBibtex("@book{t, title={The zoo}, date={2001}}\n@book{m, author={Moe, A.}, title={X}, date={2001}}");
    expect(processCitations([], l, { style: "apa", lang: "en", nocite: ["*"] }).entries.map((e) => e.key)).toEqual(["m", "t"]);
  });
  it("copes with thousands of works", () => {
    const many = parseBibtex(Array.from({ length: 5000 }, (_, k) => `@book{k${k}, author={Doe, A. and Roe, B. and Poe, C${k}. and Loe, D.}, title={T}, date={20${10 + (k % 10)}}}`).join("\n"));
    expect(processCitations([], many, { style: "apa", lang: "en", nocite: ["*"] }).entries).toHaveLength(5000);
  });
});
