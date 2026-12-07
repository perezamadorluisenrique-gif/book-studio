// The flat sheet KDP prints a paperback cover from: back cover, spine and front
// cover side by side, with bleed all round. Everything here is in inches and
// pure, so the numbers can be tested against KDP's published formula.
//
// Checked on 2026-11-10 against KDP's "Paperback cover" help page
// (kdp.amazon.com/en_US/help/topic/G201953020):
//   - spine per page: 0.002252 in black-and-white on white paper and standard colour,
//     0.0025 in on cream, 0.002347 in on premium colour (`color` here is premium);
//   - bleed 0.125 in on the top, bottom and outside edges;
//   - spine text only from 79 pages (80 in KDP's own Cover Creator), and kept
//     0.0625 in from the spine edge;
//   - KDP asks for text at least 0.125 in inside the trim and borders at least
//     0.25 in; we keep text 0.25 in inside, the stricter of the two.
// NOT on that page: the barcode size. 2 in × 1.2 in at the lower right of the back
// cover, 0.25 in from the trim, is the size of KDP's downloadable cover template and
// calculator layout, not something the help text states; it is unchanged and unverified.

import type { Paper } from "../model";
import { BLEED, type Binding, type Trim } from "../trims";

/** Spine thickness added by each page (a sheet is two pages), in inches. */
export const SPINE_PER_PAGE: Record<Paper, number> = {
  white: 0.002252,
  cream: 0.0025,
  color: 0.002347,
};

export const PAPER_LABEL: Record<Paper, string> = {
  white: "white paper",
  cream: "cream paper",
  color: "premium color paper",
};

/** Books with fewer pages than this don't get text on the spine. */
export const SPINE_TEXT_MIN_PAGES = 79;
export const SAFE = 0.25;
export const SPINE_SAFE = 0.0625;
export const BARCODE = { w: 2, h: 1.2 } as const;

// Hardcover (case laminate) cover sheet. KDP's help ("Create a Hardcover Cover", kdp.amazon.com/en_US/help/topic/
// GDTKFJPNQCBTMRV6) gives the 15 mm wrap and the 10 mm hinge and sends authors to the cover calculator for the rest.
// Measured on 2026-11-30 against that calculator (kdp.amazon.com/cover-calculator) and its downloaded template, for
// the five hardcover sizes, the three papers and 75 to 550 pages: tests/fixtures/kdp-cover-calculator.json, re-read
// with `node scripts/kdp-calculator.mjs`. Every reading matches these figures to KDP's 3 decimals:
//   - each board is the trim plus 5 mm across and 6 mm up and down, centred on the pages;
//   - the sheet runs 15 mm past every edge of the boards (the wrap);
//   - the spine is the paperback spine for the paper plus 4.8 mm for the case;
//   - the 10 mm hinge lies on each board beside the spine: no text and no barcode there;
//   - the barcode box sits 0.25 in from the hinge and 0.375 in above the bottom of the board.
// NOT given by KDP for hardcovers: the spine text minimum; the paperback one is kept.
const MM = 1 / 25.4;
export const HARDCOVER_COVER = { wrap: 15 * MM, hinge: 10 * MM, boardWidthExtra: 5 * MM, boardExtra: 6 * MM, spineExtra: 4.8 * MM, barcodeFromHinge: 0.25, barcodeFromBottom: 0.375 } as const;

export const spineWidth = (pages: number, paper: Paper = "white"): number => pages * SPINE_PER_PAGE[paper];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CoverGeometry {
  pages: number;
  paper: Paper;
  trim: Trim;
  bleed: number;
  spine: number;
  /** Whole sheet, bleed included. */
  width: number;
  height: number;
  /** Panels, measured from the top-left corner of the sheet. */
  back: Box;
  spineBox: Box;
  front: Box;
  /** The front panel and the bleed beyond it, where a cover image runs to the edge. */
  frontBleed: Box;
  barcode: Box;
  spineText: boolean;
  /** "hardcover" for a case-laminate sheet; absent for a paperback. */
  binding?: Binding;
  /** Hardcover: the boards the sheet wraps round, and the hinge on each beside the spine (inches). */
  boards?: { back: Box; front: Box };
  hinge?: number;
}

export function coverGeometry(trim: Trim, pages: number, paper: Paper = "white", binding: Binding = "paperback"): CoverGeometry {
  if (binding === "hardcover") return hardcoverGeometry(trim, pages, paper);
  const spine = spineWidth(pages, paper);
  const width = 2 * BLEED + 2 * trim.width + spine;
  const height = trim.height + 2 * BLEED;
  const back: Box = { x: BLEED, y: BLEED, w: trim.width, h: trim.height };
  const spineBox: Box = { x: BLEED + trim.width, y: BLEED, w: spine, h: trim.height };
  const front: Box = { x: BLEED + trim.width + spine, y: BLEED, w: trim.width, h: trim.height };
  const frontBleed: Box = { x: front.x, y: 0, w: trim.width + BLEED, h: height };
  const barcode: Box = { x: back.x + back.w - SAFE - BARCODE.w, y: back.y + back.h - SAFE - BARCODE.h, w: BARCODE.w, h: BARCODE.h };
  return { pages, paper, trim, bleed: BLEED, spine, width, height, back, spineBox, front, frontBleed, barcode, spineText: pages >= SPINE_TEXT_MIN_PAGES };
}

/** Pixels a flat cover image needs for 300 ppi at this size. */
export function coverPixels(g: CoverGeometry, ppi = 300): { width: number; height: number } {
  return { width: Math.ceil(g.width * ppi), height: Math.ceil(g.height * ppi) };
}

/** Spine of a hardcover: the pages plus the case. */
export const hardcoverSpineWidth = (pages: number, paper: Paper = "white"): number => spineWidth(pages, paper) + HARDCOVER_COVER.spineExtra;

function hardcoverGeometry(trim: Trim, pages: number, paper: Paper): CoverGeometry {
  const { wrap, hinge, boardWidthExtra, boardExtra, barcodeFromHinge, barcodeFromBottom } = HARDCOVER_COVER;
  const spine = hardcoverSpineWidth(pages, paper);
  const boardW = trim.width + boardWidthExtra;
  const boardH = trim.height + boardExtra;
  const width = 2 * wrap + 2 * boardW + spine;
  const height = boardH + 2 * wrap;
  // Panels are trim-sized, on the boards: flush with the outer edge, 5 mm short of the spine, centred up and down.
  const y = wrap + boardExtra / 2;
  const backBoard: Box = { x: wrap, y: wrap, w: boardW, h: boardH };
  const spineBox: Box = { x: wrap + boardW, y, w: spine, h: trim.height };
  const frontBoard: Box = { x: spineBox.x + spine, y: wrap, w: boardW, h: boardH };
  const back: Box = { x: wrap, y, w: trim.width, h: trim.height };
  const front: Box = { x: frontBoard.x + boardWidthExtra, y, w: trim.width, h: trim.height };
  // The front image runs from the spine fold over the whole board and its wrap, or the hinge shows a strip of the back.
  const frontBleed: Box = { x: frontBoard.x, y: 0, w: boardW + wrap, h: height };
  const barcode: Box = { x: spineBox.x - hinge - barcodeFromHinge - BARCODE.w, y: wrap + boardH - barcodeFromBottom - BARCODE.h, w: BARCODE.w, h: BARCODE.h };
  return { pages, paper, trim, bleed: wrap, spine, width, height, back, spineBox, front, frontBleed, barcode, spineText: pages >= SPINE_TEXT_MIN_PAGES, binding: "hardcover", boards: { back: backBoard, front: frontBoard }, hinge };
}
