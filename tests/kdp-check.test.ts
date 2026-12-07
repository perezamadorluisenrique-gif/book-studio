/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { buildBook, exportCover, exportPdf } from "../src/app/pipeline";
import { coverGeometry } from "../src/engine/cover/geometry";
import { trimById } from "../src/engine/trims";
import { checkKdpCoverPdf, checkKdpPdf } from "../scripts/kdp-check";
import { testFonts } from "./helpers/fonts";
import { fsVault } from "./helpers/fsVault";

describe("KDP check of a print PDF", async () => {
  const fonts = await testFonts();
  const built = await buildBook(fsVault("sample/leyendas"), "Leyendas y rimas.md", fonts);
  const pdf = await exportPdf(built, fonts);
  const trim = trimById("6x9")!;

  it("passes the English sample too, with letter expansion and hanging punctuation", async () => {
    const oz = await buildBook(fsVault("sample/oz"), "The Wonderful Wizard of Oz.md", fonts);
    const ozPdf = await exportPdf(oz, fonts);
    const r = await checkKdpPdf(ozPdf.data, trim, { bleed: false, insideMarginPt: oz.layout.margins.inside });
    expect(r.errors).toEqual([]);
    expect(oz.layout.pages.some((p) => p.draws.some((d) => d.kind === "text" && d.scale !== undefined && d.scale !== 1))).toBe(true);
  });

  it("passes the Spanish sample as exported", async () => {
    const r = await checkKdpPdf(pdf.data, trim, { bleed: false, insideMarginPt: built.layout.margins.inside });
    expect(r.errors).toEqual([]);
    expect(r.pages).toBeGreaterThanOrEqual(24);
  });

  it("flags a page size that is not the trim, a missing bleed and a thin gutter", async () => {
    const wrongTrim = await checkKdpPdf(pdf.data, trimById("5x8")!, { bleed: false });
    expect(wrongTrim.errors.some((e) => e.includes("expected 5.000 in × 8.000 in"))).toBe(true);
    const wantedBleed = await checkKdpPdf(pdf.data, trim, { bleed: true });
    expect(wantedBleed.errors.some((e) => e.includes("6.125 in × 9.250 in"))).toBe(true);
    const thin = await checkKdpPdf(pdf.data, trim, { bleed: false, insideMarginPt: 18 });
    expect(thin.errors.some((e) => e.startsWith("Inside margin 0.250 in"))).toBe(true);
  });
}, 60_000);

describe("KDP check of a cover PDF", async () => {
  const fonts = await testFonts();
  const built = await buildBook(fsVault("sample/oz"), "The Wonderful Wizard of Oz.md", fonts);
  const pages = built.layout.pages.length;
  const trim = trimById("6x9")!;

  it("passes the paperback and the hardcover sheet Book Studio writes for the sample", async () => {
    expect(pages).toBeGreaterThanOrEqual(75);
    for (const binding of ["paperback", "hardcover"] as const) {
      const geometry = coverGeometry(trim, pages, "white", binding);
      const cover = await exportCover(built, fonts, { geometry });
      const r = await checkKdpCoverPdf(cover.data, geometry);
      expect(r.errors, binding).toEqual([]);
      expect(r.pages).toBe(1);
    }
  });

  it("flags a sheet sized for another page count or binding", async () => {
    const geometry = coverGeometry(trim, pages, "white", "hardcover");
    const cover = await exportCover(built, fonts, { geometry: coverGeometry(trim, pages, "white") });
    const r = await checkKdpCoverPdf(cover.data, geometry);
    expect(r.errors.some((e) => e.includes("KDP's calculator gives") && e.includes("hardcover"))).toBe(true);
    const short = await checkKdpCoverPdf(cover.data, coverGeometry(trim, 40, "white", "hardcover"));
    expect(short.errors.some((e) => e.includes("KDP hardcovers have 75 to 550"))).toBe(true);
  });
}, 60_000);
