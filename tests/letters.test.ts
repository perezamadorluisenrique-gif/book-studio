// Letters the fonts can't draw: accents written the Mac way join up, maths and Greek letters borrow another font, and what is left is said out loud.
import { describe, expect, it } from "vitest";
import { buildBook } from "../src/app/pipeline";
import { runPreflight } from "../src/engine/preflight";
import { projectFromText } from "../src/project/import-text";
import { projectToVault } from "../src/project/to-vault";
import { testFonts } from "./helpers/fonts";

async function build(text: string) {
  const fonts = await testFonts();
  const { project } = projectFromText(`# Uno\n\n${text}`, { id: "p", now: 1, language: "es", name: "Libro" });
  const vault = projectToVault(project);
  const { book, layout } = await buildBook(vault, vault.bookPath, fonts);
  const printed = layout.pages.flatMap((p) => p.draws.flatMap((d) => (d.kind === "text" ? [d] : [])));
  const boxes = printed.flatMap((d) => fonts.shape(d.face, d.text).glyphs.filter((g) => g.id === 0));
  const report = await runPreflight({ book, layout, fonts });
  return { words: printed.map((d) => d.text).join(""), boxes: boxes.length, warnings: layout.warnings.map((w) => w.message).filter((m) => /No bundled font/.test(m)), letters: report.findings.filter((f) => f.rule === "letters"), passed: report.passed.some((r) => r.id === "letters") };
}

describe("letters on the page", () => {
  it("prints accents written as separate marks, as Macs and PDFs store them", async () => {
    const typed = "El niño comió ñandú: ¿qué pingüino?";
    const mac = await build(typed.normalize("NFD"));
    const same = await build(typed);
    expect(mac.words).toBe(same.words);
    expect(mac).toMatchObject({ boxes: 0, warnings: [], letters: [], passed: true });
  });

  it("borrows another bundled font for maths signs and Greek letters", async () => {
    expect(await build("El ángulo α, x ≤ y ≠ ∞ y la suma ∑ de π.")).toMatchObject({ boxes: 0, warnings: [], passed: true });
  });

  it("names the letters it can't print, and the KDP check fails", async () => {
    const r = await build("Escribió سلام en la pared.");
    expect(r.boxes).toBeGreaterThan(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("س (U+0633)");
    expect(r.letters).toMatchObject([{ severity: "error" }]);
    expect(r.letters[0].page).toBeTruthy();
    expect(r.passed).toBe(false);
  });

  it("names a dozen of them and counts the rest", async () => {
    const r = await build("Съешь ещё этих мягких французских булок, да выпей же чаю.");
    expect(r.warnings[0].match(/U\+/g)).toHaveLength(12);
    expect(r.warnings[0]).toMatch(/ and \d+ more/);
  });
});
