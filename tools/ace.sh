#!/usr/bin/env bash
# Runs Ace by DAISY (the EPUB accessibility checker) on every EPUB under the
# given folders (default: the EPUBs tests/epubcheck.test.ts leaves in
# out/epub-check/ and the site downloads) and fails on any violation.
# Needs Node and a Chromium: set CHROMIUM to its path (Playwright's works).
# Installs Ace once into out/ace.
set -euo pipefail
dirs=("$@")
[ ${#dirs[@]} -eq 0 ] && dirs=(out/epub-check dist/web/downloads)
ace_dir="out/ace"
if [ ! -f "$ace_dir/node_modules/@daisy/ace-cli/bin/ace.js" ]; then
  mkdir -p "$ace_dir"
  (cd "$ace_dir" && npm init -y >/dev/null && PUPPETEER_SKIP_DOWNLOAD=1 npm i --silent --no-audit --no-fund @daisy/ace@1.3.5)
fi
chromium="${CHROMIUM:-${E2E_CHROMIUM:-}}"
if [ -z "$chromium" ]; then
  chromium="$(find "${PLAYWRIGHT_BROWSERS_PATH:-/opt/pw-browsers}" -name chrome -type f 2>/dev/null | head -1 || true)"
fi
[ -n "$chromium" ] || { echo "Set CHROMIUM to a Chromium or Chrome binary." >&2; exit 2; }
# The free edition writes no schema.org accessibility metadata (that is the paid
# accessibility pack), so for an EPUB with none Ace's metadata-* rules are
# skipped; every content rule still counts. With any metadata, all rules count.
status=0
count=0
while IFS= read -r -d '' f; do
  count=$((count + 1))
  rep="out/ace-reports/$(basename "$f" .epub)"
  rm -rf "$rep"
  PUPPETEER_EXECUTABLE_PATH="$chromium" node "$ace_dir/node_modules/@daisy/ace-cli/bin/ace.js" -f -o "$rep" "$f" >/dev/null 2>&1 || true
  if [ ! -f "$rep/report.json" ]; then echo "Ace: $f produced no report"; status=1; continue; fi
  strict=1
  unzip -p "$f" EPUB/package.opf | grep -q "schema:accessMode" || strict=0
  out="$(STRICT=$strict node -e '
const r = require(process.argv[1]);
const found = [];
for (const a of r.assertions || []) for (const x of a.assertions || [a]) if (process.env.STRICT === "1" || !x["earl:test"]["dct:title"].startsWith("metadata-")) found.push(`${a["earl:testSubject"].url}: ${x["earl:test"]["dct:title"]} (${x["earl:test"]["earl:impact"]})`);
console.log(found.length ? [...new Set(found)].join("\n") : "");
' "$PWD/$rep/report.json")"
  if [ -n "$out" ]; then echo "Ace: $f FAILED"; echo "$out"; status=1; else echo "Ace: $f passed"; fi
done < <(find "${dirs[@]}" -name '*.epub' -print0 2>/dev/null)
[ "$count" -gt 0 ] || { echo "No EPUBs found in ${dirs[*]}" >&2; exit 2; }
exit $status
