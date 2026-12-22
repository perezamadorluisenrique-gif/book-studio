// LaTeX text as found in .bib files → plain text, with <i>, <sup>, <sub> for the little markup a title may carry.

/** Around text the file protects with braces (`{NASA}`): its capitals stay. Private-use characters, removed by `unprotect`. */
export const KEEP_OPEN = "\uE0E0";
export const KEEP_CLOSE = "\uE0E1";

const ACCENTS: Record<string, string> = { "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", '"': "\u0308", "=": "\u0304", ".": "\u0307", c: "\u0327", v: "\u030C", u: "\u0306", H: "\u030B", k: "\u0328", r: "\u030A", d: "\u0323", b: "\u0331" };
const SYMBOLS: Record<string, string> = {
  ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "i", j: "j", dh: "ð", DH: "Ð", th: "þ", TH: "Þ",
  textendash: "–", textemdash: "—", ldots: "…", dots: "…", textellipsis: "…", textquoteright: "’", textquoteleft: "‘", textquotedblleft: "“", textquotedblright: "”", textquotesingle: "'", guillemotleft: "«", guillemotright: "»",
  textordfeminine: "ª", textordmasculine: "º", textdegree: "°", degree: "°", textregistered: "®", texttrademark: "™", copyright: "©", textexclamdown: "¡", textquestiondown: "¿", textbackslash: "\\", textasciitilde: "~", textunderscore: "_", textbar: "|", textless: "<", textgreater: ">",
  euro: "€", texteuro: "€", pounds: "£", S: "§", P: "¶", times: "×", alpha: "α", beta: "β", gamma: "γ", delta: "δ", mu: "μ", pi: "π", LaTeX: "LaTeX", TeX: "TeX",
};
const MARKUP: Record<string, string> = { emph: "i", textit: "i", mkbibemph: "i", textsuperscript: "sup", mkbibsuperscript: "sup", textsubscript: "sub" };

/** Text safe to sit beside our own tags: a literal "<i>" in a title is not markup. */
const literal = (s: string) => s.replace(/<(?=\/?(i|sup|sub)>)/g, "‹");

export function decodeLatex(src: string): string {
  let i = 0;

  /** The argument after a command: a `{group}`, a `\command`, or one character. */
  const argument = (raw = false): string => {
    while (/\s/.test(src[i] ?? "")) i++;
    if (src[i] === "{") {
      i++;
      return raw ? rawGroup() : group();
    }
    if (src[i] === "\\") return command();
    const ch = String.fromCodePoint(src.codePointAt(i) ?? 32);
    i += ch.length;
    return ch;
  };

  /** Everything to the matching brace, untouched (web addresses). */
  const rawGroup = (): string => {
    let depth = 1;
    let out = "";
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) {
        i++;
        break;
      }
      out += src[i];
    }
    return out.replace(/\\([%_#&~])/g, "$1");
  };

  const command = (): string => {
    i++; // the backslash
    const word = /^[A-Za-z]+/.exec(src.slice(i))?.[0];
    const name = word ?? src[i] ?? "";
    i += name.length;
    if (ACCENTS[name] && (!word || word.length === 1)) {
      const arg = argument();
      const text = arg.replace(/[\uE0E0\uE0E1]/g, "");
      const first = [...text][0] ?? "";
      return first + ACCENTS[name] + text.slice(first.length);
    }
    if (!word) return name === "\\" ? " " : name === "-" || name === "/" ? "" : name === "," || name === ";" || name === ":" || name === " " ? " " : name;
    if (word === "url" || word === "path") return literal(argument(true));
    if (word === "href") {
      argument(true);
      return argument();
    }
    if (MARKUP[word]) {
      const arg = argument();
      return `<${MARKUP[word]}>${arg}</${MARKUP[word]}>`;
    }
    // A space after a command name only ends the name.
    if (/\s/.test(src[i] ?? "")) while (/\s/.test(src[i] ?? "")) i++;
    else if (src.startsWith("{}", i)) i += 2;
    return SYMBOLS[word] ?? "";
  };

  const group = (): string => {
    let out = "";
    while (i < src.length) {
      const ch = src[i];
      if (ch === "}") {
        i++;
        return out;
      }
      if (ch === "{") {
        i++;
        // `{\'a}` groups an accent; `{NASA}` protects capitals.
        const accent = src[i] === "\\";
        const inner = group();
        out += accent ? inner : KEEP_OPEN + inner + KEEP_CLOSE;
        continue;
      }
      if (ch === "\\") {
        out += command();
        continue;
      }
      if (ch === "$") {
        i++;
        continue;
      }
      if (ch === "~") {
        out += " ";
        i++;
        continue;
      }
      if (src.startsWith("---", i)) {
        out += "—";
        i += 3;
        continue;
      }
      if (src.startsWith("--", i)) {
        out += "–";
        i += 2;
        continue;
      }
      if (src.startsWith("``", i)) {
        out += "“";
        i += 2;
        continue;
      }
      if (src.startsWith("''", i)) {
        out += "”";
        i += 2;
        continue;
      }
      out += ch === "<" ? literal(src.slice(i, i + 6))[0] : ch;
      i++;
    }
    return out;
  };

  let out = "";
  // A stray closing brace ends a group early; carry on with what is left.
  while (i < src.length) out += group();
  return out.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function unprotect(s: string): string {
  return s.replace(/[\uE0E0\uE0E1]/g, "");
}

const ENGLISH = /\b(the|of|and|for|with|from|to|on|an|by|how|what|is|are)\b/i;
const ROMANCE = /(^|\s)(de|la|el|los|las|del|y|en|para|por|una?|le|les|des|du|et|und|der|die|das|di|il|e|da|do)(\s|$)/i;

/**
 * English titles in .bib files are Written Like This, with braces around names; APA and Vancouver want them
 * written like a sentence. Titles in other languages, or already in sentence case, are left alone.
 */
export function sentenceCase(title: string, language?: string): string {
  const english = language ? /^(en|english|american|british|ukenglish|usenglish)/i.test(language) : ENGLISH.test(title) && !ROMANCE.test(title);
  if (!english) return title;
  const words = unprotect(title).split(/\s+/).filter((w) => /^\p{L}{4,}/u.test(w));
  const capital = words.filter((w) => /^\p{Lu}/u.test(w)).length;
  if (words.length < 2 || capital / words.length < 0.7) return title;
  let depth = 0;
  let start = true;
  return title.replace(/<\/?\w+>|[\uE0E0\uE0E1]|[\p{L}\p{N}][\p{L}\p{N}'’]*|[^\p{L}\p{N}]/gu, (w) => {
    if (w === KEEP_OPEN) depth++;
    else if (w === KEEP_CLOSE) depth--;
    if (/^[:?!.—]$/.test(w)) start = true;
    if (!/^[\p{L}\p{N}]/u.test(w)) return w;
    const first = start;
    start = false;
    // Protected words, acronyms and names such as "iPhone" keep their capitals.
    if (depth > 0 || first || /\p{L}.*\p{Lu}/u.test(w) || w === "I") return w;
    return w.toLowerCase();
  });
}
