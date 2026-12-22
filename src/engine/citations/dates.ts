import type { PartialDate } from "./types";

/** "2019", "2019-05", "2019-05-28", "1999/2001", "ca. 1980" or words ("in press"); undefined for none. */
export function parseDate(raw: string): PartialDate | undefined {
  const s = raw.trim();
  if (!s || /^(n\.?\s?d\.?|s\.?\s?f\.?|sin fecha|no date|\[s\.\s?f\.\])$/i.test(s)) return undefined;
  const circa = /^(ca?\.|circa|~)\s*/i.exec(s);
  const body = (circa ? s.slice(circa[0].length) : s).replace(/T\d.*$/, "")
    // An open range ("2004/..") is printed by the end it has.
    .replace(/^\.\.\/|\/\.\.$/g, "")
    .replace(/[~?]+$/, "");
  const m = /^(\d{1,4})(?:-(\d{1,2})(?!\d))?(?:-(\d{1,2}))?(?:\s*[/–—-]+\s*(\d{4})?[-\d]*)?$/.exec(body);
  if (!m) {
    const year = /^\[?(\d{4})\]?[a-z]?$/.exec(body);
    return year ? { year: Number(year[1]) } : { year: 0, text: s };
  }
  const out: PartialDate = { year: Number(m[1]) };
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month >= 1 && month <= 12) {
    out.month = month;
    if (day >= 1 && day <= 31) out.day = day;
  }
  if (m[4] && Number(m[4]) !== out.year) out.endYear = Number(m[4]);
  if (circa || /[~]$/.test(s)) out.circa = true;
  return out;
}
