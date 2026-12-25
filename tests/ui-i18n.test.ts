import { describe, expect, it } from "vitest";
import { CATALOGS, detectLocale, EN, LOCALES, setLocale, t, tn } from "../src/app/ui-i18n";

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("ui-i18n", () => {
  it("has a catalog for each language, with exactly the English keys", () => {
    expect(Object.keys(CATALOGS).sort()).toEqual([...LOCALES].sort());
    for (const lang of LOCALES) expect(Object.keys(CATALOGS[lang]).sort(), lang).toEqual(Object.keys(EN).sort());
  });

  it("has no empty text", () => {
    for (const lang of LOCALES) for (const [k, v] of Object.entries(CATALOGS[lang])) expect(v.trim(), `${lang} ${k}`).not.toBe("");
  });

  it("uses the same {placeholders} in every language", () => {
    for (const lang of LOCALES) for (const k of Object.keys(EN) as (keyof typeof EN)[]) expect(holes(CATALOGS[lang][k]), `${lang} ${k}`).toEqual(holes(EN[k]));
  });

  it("has both plural forms wherever one exists", () => {
    for (const k of Object.keys(EN)) {
      if (k.endsWith(".one")) expect(k.replace(/\.one$/, ".other") in EN, k).toBe(true);
    }
  });

  it("detects the language and fills in values", () => {
    expect(detectLocale("es-MX")).toBe("es");
    expect(detectLocale("es")).toBe("es");
    expect(detectLocale("en-US")).toBe("en");
    expect(detectLocale("fr")).toBe("fr");
    expect(detectLocale("de-AT")).toBe("de");
    expect(detectLocale("pt-BR")).toBe("pt-BR");
    expect(detectLocale("pt")).toBe("en");
    expect(detectLocale("zh-CN")).toBe("zh");
    expect(detectLocale("zh-TW")).toBe("en");
    expect(detectLocale("it")).toBe("en");
    expect(detectLocale(undefined)).toBe("en");
    setLocale("es");
    expect(t("btn.pdf")).toBe("Exportar PDF de impresión");
    expect(tn("n.problem", 1)).toBe("1 problema");
    expect(tn("n.problem", 2)).toBe("2 problemas");
    setLocale("en");
    expect(t("btn.pdf")).toBe("Export print PDF");
    expect(tn("kdp.verdictWarn", 1)).toBe("No blocking problems. 1 thing to check before you upload.");
  });
});
