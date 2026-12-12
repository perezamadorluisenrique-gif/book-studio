// Reads KDP's own cover calculator (kdp.amazon.com/cover-calculator) for every hardcover size and a spread of
// paperback sizes, and writes what it answers to tests/fixtures/kdp-cover-calculator.json. The cover tests
// compare the engine's cover sheet with those readings, so a change on KDP's side shows up as a failing test
// once the fixture is read again (a test asks for that every 180 days).
//
//   node scripts/kdp-calculator.mjs            read the calculator and rewrite the fixture
//   node scripts/kdp-calculator.mjs --check    read it and fail if the fixture no longer matches
//
// Needs network access to kdp.amazon.com. Behind a proxy, run it with NODE_USE_ENV_PROXY=1.

import { readFileSync, writeFileSync } from "node:fs";

const URL_TABLE = "https://kdp.amazon.com/cover-calculator/measurements-table";
const FIXTURE = new URL("../tests/fixtures/kdp-cover-calculator.json", import.meta.url);

/** Book Studio's paper names, as the calculator's paper and interior fields. */
const PAPER = {
  white: { paperType: "WHITE", interiorType: "BLACK_AND_WHITE" },
  cream: { paperType: "CREAM", interiorType: "BLACK_AND_WHITE" },
  color: { paperType: "COLOR", interiorType: "PREMIUM_COLOR" },
};

const HARDCOVER_TRIMS = ["5.5x8.5", "6x9", "6.14x9.21", "7x10", "8.25x11"];
const PAPERBACK_TRIMS = ["5x8", "6x9", "8.5x11", "8.27x11.69"];

const CASES = [
  ...HARDCOVER_TRIMS.flatMap((trim) => Object.keys(PAPER).flatMap((paper) => [75, 200, 550].map((pages) => ({ binding: "hardcover", trim, paper, pages })))),
  ...PAPERBACK_TRIMS.flatMap((trim) => Object.keys(PAPER).flatMap((paper) => [24, 300, 828].map((pages) => ({ binding: "paperback", trim, paper, pages })))),
];

const trimField = (id) => id.replace(/\./g, "_").replace("x", "X") + "IN";

function parseTable(html) {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const rows = {};
  for (const m of text.matchAll(/(\d+) ([A-Za-z ]+?) ([\d.]+) ([\d.]+)/g)) rows[m[2].trim()] = [Number(m[3]), Number(m[4])];
  return rows;
}

async function read(c) {
  const body = new URLSearchParams({
    bindingType: c.binding === "hardcover" ? "CASE_LAMINATE" : "PAPERBACK",
    ...PAPER[c.paper],
    rightToLeft: "false",
    trimSize: trimField(c.trim),
    unit: "inches",
    pageCount: String(c.pages),
  });
  if (c.binding === "hardcover") body.set("coverType", "CASE_LAMINATE");
  const res = await fetch(URL_TABLE, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  if (!res.ok) throw new Error(`${c.binding} ${c.trim} ${c.paper} ${c.pages}: HTTP ${res.status}`);
  const t = parseTable(await res.text());
  if (!t["Full Cover"] || !t["Spine"]) throw new Error(`${c.binding} ${c.trim} ${c.paper} ${c.pages}: the calculator answered without a measurements table`);
  return {
    ...c,
    fullCover: t["Full Cover"],
    // The board for a hardcover, the trim for a paperback.
    frontCover: t["Front Cover"],
    spine: t["Spine"][0],
    spineMargin: t["Spine Margin"]?.[0],
    barcodeMargin: t["Barcode Margin"],
    ...(c.binding === "hardcover" ? { wrap: t["Wrap"]?.[0], hinge: t["Hinge"]?.[0], margin: t["Margin"]?.[0] } : { bleed: t["Bleed"]?.[0], margin: t["Margin"]?.[0] }),
  };
}

const rows = [];
for (const c of CASES) {
  rows.push(await read(c));
  await new Promise((r) => setTimeout(r, 300));
}

const fixture = {
  checked: new Date().toISOString().slice(0, 10),
  source: "https://kdp.amazon.com/cover-calculator",
  how: "POST cover-calculator/measurements-table, as the calculator page does; inches, rounded by KDP to 3 decimals. Written by scripts/kdp-calculator.mjs.",
  rows,
};

if (process.argv.includes("--check")) {
  const old = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const diff = JSON.stringify(old.rows) !== JSON.stringify(rows);
  console.log(diff ? "KDP's cover calculator answers differently from the fixture: run without --check and look at the diff." : `The fixture still matches KDP's cover calculator (${rows.length} readings).`);
  process.exit(diff ? 1 : 0);
}
writeFileSync(FIXTURE, JSON.stringify(fixture, null, 2) + "\n");
console.log(`Wrote ${rows.length} readings to tests/fixtures/kdp-cover-calculator.json`);
