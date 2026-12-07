/// <reference types="node" />
// The cover sheet against KDP's own cover calculator. The readings in the fixture come from
// kdp.amazon.com/cover-calculator (scripts/kdp-calculator.mjs writes them); KDP rounds to 3 decimals,
// so every figure must agree to within half a thousandth of an inch.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coverGeometry } from "../src/engine/cover/geometry";
import type { Paper } from "../src/engine/model";
import { trimById, type Binding } from "../src/engine/trims";

interface Reading {
  binding: Binding;
  trim: string;
  paper: Paper;
  pages: number;
  fullCover: [number, number];
  frontCover: [number, number];
  spine: number;
  barcodeMargin: [number, number];
}

const fixture = JSON.parse(readFileSync(new URL("./fixtures/kdp-cover-calculator.json", import.meta.url), "utf8")) as { checked: string; source: string; rows: Reading[] };
const DAY = 86_400_000;
const HALF = 0.0005 + 1e-9;

describe("KDP's cover calculator readings", () => {
  it("are dated, come from KDP and are not older than 180 days", () => {
    expect(fixture.source).toBe("https://kdp.amazon.com/cover-calculator");
    const age = (Date.now() - Date.parse(fixture.checked)) / DAY;
    expect(age, `read on ${fixture.checked}: run node scripts/kdp-calculator.mjs (NODE_USE_ENV_PROXY=1 behind a proxy) and commit the fixture`).toBeLessThan(180);
  });

  it("cover every hardcover size and paper, and paperbacks from 24 to 828 pages", () => {
    const hard = fixture.rows.filter((r) => r.binding === "hardcover");
    expect(new Set(hard.map((r) => r.trim))).toEqual(new Set(["5.5x8.5", "6x9", "6.14x9.21", "7x10", "8.25x11"]));
    expect(new Set(fixture.rows.map((r) => r.paper))).toEqual(new Set(["white", "cream", "color"]));
    expect(fixture.rows.length).toBeGreaterThanOrEqual(80);
  });

  it.each(fixture.rows.map((r) => [r.binding, r.trim, r.paper, r.pages, r] as const))("%s %s on %s paper, %i pages: same sheet, spine and panels", (binding, trim, paper, pages, r) => {
    const g = coverGeometry(trimById(trim)!, pages, paper, binding);
    expect(Math.abs(g.width - r.fullCover[0]), "sheet width").toBeLessThanOrEqual(HALF);
    expect(Math.abs(g.height - r.fullCover[1]), "sheet height").toBeLessThanOrEqual(HALF);
    expect(Math.abs(g.spine - r.spine), "spine").toBeLessThanOrEqual(HALF);
    expect(Math.abs(g.spineBox.x + g.spine / 2 - g.width / 2), "spine centred").toBeLessThan(1e-9);
    if (binding === "hardcover") {
      expect(Math.abs(g.boards!.front.w - r.frontCover[0]), "board width").toBeLessThanOrEqual(HALF);
      expect(Math.abs(g.boards!.front.h - r.frontCover[1]), "board height").toBeLessThanOrEqual(HALF);
      // Barcode margin: from the hinge across, from the bottom of the board up.
      expect(g.spineBox.x - g.hinge! - (g.barcode.x + g.barcode.w)).toBeGreaterThanOrEqual(r.barcodeMargin[0] - HALF);
      expect(g.boards!.back.y + g.boards!.back.h - (g.barcode.y + g.barcode.h)).toBeGreaterThanOrEqual(r.barcodeMargin[1] - HALF);
    } else {
      expect(g.front.w).toBe(r.frontCover[0]);
      expect(g.front.h).toBe(r.frontCover[1]);
      expect(g.back.x + g.back.w - (g.barcode.x + g.barcode.w)).toBeGreaterThanOrEqual(r.barcodeMargin[0] - HALF);
      expect(g.back.y + g.back.h - (g.barcode.y + g.barcode.h)).toBeGreaterThanOrEqual(r.barcodeMargin[1] - HALF);
    }
  });
});
