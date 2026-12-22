import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBibtex, parseCslJson, processCitations, type Library } from "../../src/engine/citations";
import { show } from "./check";

const read = (name: string) => readFileSync(new URL(`../fixtures/citations/${name}`, import.meta.url), "utf8");
const list = (l: Library) => processCitations([], l, { style: "apa", lang: "en", nocite: ["*"] }).entries.map((e) => show(e.runs));

describe("real exports of Better BibTeX", () => {
  it("reads a .bib", () => {
    const l = parseBibtex(read("better-biblatex.bib"));
    expect(l.problems).toEqual([]);
    expect(list(l)).toEqual([
      "Cappello, F., Jacquelin, M., Marchal, L., Robert, Y., & Snir, M. (2011). Comparing archival policies for Blue Waters. In *High Performance Computing (HiPC), 2011 18th international conference on* (pp. 1–10). IEEE. https://doi.org/10.1109/HiPC.2011.6152428",
      "Cumming, B., Fourestey, G., Fuhrer, O., Gysi, T., Fatica, M., & Schulthess, T. C. (2014). Application centric energy-efficiency study of distributed multi-core and hybrid CPU-GPU systems. In *Proceedings of the international conference for High Performance Computing, Networking, Storage and Analysis* (pp. 819–829). IEEE Press. https://doi.org/10.1109/SC.2014.72",
      "Taylor, K. E., Stouffer, R. J., & Meehl, G. A. (2011). An overview of CMIP5 and the Experiment Design. *Bulletin of the American Meteorological Society, 93*, 485–498. https://doi.org/10.1175/BAMS-D-11-00094.1",
    ]);
  });
  it("reads a CSL-JSON", () => {
    const l = parseCslJson(read("better-csl.json"));
    expect(l.problems).toEqual([]);
    expect(list(l)).toEqual([
      "Adams, N. K., DeSilva, S. L., Self, S., Salas, G., Schubring, S., Permenter, J. L., & Arbesman, K. (2014–2015). The physical volcanology of the 1600 eruption of Huaynaputina, southern Peru. *Bulletin of Volcanology, 62*, 493–518.",
      "Berndt, R. (1994). Skizze zur Auslegungsgeschichte der Bücher *Prouerbia* und *Ecclesiastes* in der abendländischen Kirche. *Sacris Erudiri, 34*, 5–32. https://doi.org/10.1484/J.SE.2.303788",
      "Dunning, A. N. J. (2016). *Samuel Presbiter: Notes from the school of William de Montibus. Collecta ex diuersis auditis in scola magistri Willelmi de Monte*. Pontifical Institute of Mediaeval Studies.",
      expect.stringMatching(/^Wordsworth, J\. \(Ed\.\)\. \(1883\)\. /) as string,
    ]);
  });
});

describe("BibTeX", () => {
  const one = (src: string) => list(parseBibtex(src))[0];
  it("reads LaTeX accents, macros, emphasis inside an italic title, joined values and dates by month name", () => {
    expect(one(`@string{mit = "MIT " # "Press"}\n@book(k, author = "Garc{\\'\\i}a, Jos\\'e and M{\\"u}ller, K.", title = "Ni{\\~n}os \\& \\emph{juegos}", publisher = mit, year = 1999)`)).toBe("García, J., & Müller, K. (1999). *Niños & *juegos. MIT Press.");
  });
  it("lets a chapter take its book's data from crossref", () => {
    expect(one("@incollection{a, author={Doe, A.}, title={Part}, pages={1--9}, crossref={b}}\n@collection{b, editor={Roe, B.}, title={Whole}, date={2001}, publisher={P}}")).toBe("Doe, A. (2001). Part. In B. Roe (Ed.), *Whole* (pp. 1–9). P.");
  });
  it("names the conference when there are no proceedings, and never leaves an empty “In”", () => {
    expect(one("@inproceedings{k, author={Doe, A.}, title={Talk}, eventtitle={Big Conference}, date={2001}}")).toBe("Doe, A. (2001). Talk. In *Big Conference*.");
    expect(one("@inproceedings{k, author={Doe, A.}, title={Talk}, date={2001}}")).not.toContain("In");
  });
  it("reads the initials of PubMed and the open dates of EDTF", () => {
    expect(one("@book{k, author={Doe, AB}, title={T}, date={2004/..}}")).toBe("Doe, A. B. (2004). *T*.");
  });
  it("says what it could not read, and reads the rest", () => {
    const l = parseBibtex("@book{a, title={One}, date={2001}\n\n@book{b, title={Two}, date={2002}}\n@book{b, title={Three}}\n@article{, title={No key}}\n@book{c, title={Four}}");
    expect([...l.refs.keys()]).toEqual(["a", "b", "c"]);
    expect(l.problems.map((p) => [p.line, p.message])).toEqual([
      [1, 'The entry "a" is not closed or has a badly written field.'],
      [4, 'The key "b" is used twice; the first one is kept.'],
      [5, "An entry has no citation key."],
    ]);
  });
  it.each(["", "not a bibliography", "@", "@book{", "@book{k", "@book{k,", "@book{k, title", "@book{k, title={", "{}}{", "@string{", "@comment{"])("never throws: %j", (src) => {
    expect(() => list(parseBibtex(src))).not.toThrow();
  });
});

describe("CSL-JSON", () => {
  it.each([["{", "not valid JSON"], ['{"a":1}', "not a list of references"], ["[{}]", "no id"]])("says what is wrong with %s", (src, words) => {
    expect(parseCslJson(src).problems[0].message).toContain(words);
  });
  it("keeps only the markup it knows", () => {
    expect(list(parseCslJson('[{"id":"k","type":"book","title":"H<sub>2</sub>O <script>x</script><i>in situ</i>","issued":{"date-parts":[["2001"]]}}]'))[0]).toBe("*H<sub>2</sub>O x*in situ. (2001).");
  });
});
