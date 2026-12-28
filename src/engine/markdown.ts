// Obsidian-flavoured Markdown → book blocks.
//
// Obsidian syntax (comments, wikilinks, embeds, highlights, block ids, footnotes,
// callouts) is rewritten before lexing, always keeping the line count intact so
// audit messages can point at the right line of the note.

import { Lexer, type Token, type Tokens } from "marked";
import { parseDocument } from "yaml";
import { joinSplitCitations, replaceCitations, type CiteGroup } from "./citations";
import type { Block, BookWarning, ImageRef, Inline, InlineStyle, PdfInsert, SourceRef } from "./model";
import { latexToMarkup, MATH_CLOSE, MATH_IT_CLOSE, MATH_IT_OPEN, MATH_OPEN, MATH_SUB_CLOSE, MATH_SUB_OPEN, MATH_SUP_CLOSE, MATH_SUP_OPEN } from "./math";
import { smartenInlines } from "./typography";

const NOTE_OPEN = "";
const NOTE_CLOSE = "";
/** Marks where an inline footnote `^[` starts while its matching `]` is found. */
const INLINE_NOTE = "\uE0F0";
const EMBED_OPEN = "";
const EMBED_CLOSE = "";

/** Stands for the `|` before an embed's size, which would split a table cell. */
const SIZE_MARK = "\uE0F5";
/** Around the number of a citation found in the text, until the whole book is read and it can be written. */
export const CITE_OPEN = "\uE0E2";
export const CITE_CLOSE = "\uE0E3";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

export interface ParseContext {
  file: string;
  lang: string;
  smart: boolean;
  nextId: () => string;
  /** Resolve a link target written in `file` to a vault path. */
  resolve: (target: string, from: string) => string | null;
  /** Read a note for transclusion (`![[Other note]]`). */
  readNote: (path: string) => Promise<string>;
  warnings: BookWarning[];
  depth?: number;
  /** Footnote definitions of the note being parsed; embedded notes add theirs here. */
  noteDefs?: Map<string, NoteDef>;
  /** Reads a PDF whose pages go in the print book (Pro); null keeps it as a box with its name. */
  pdfInsert?: (path: string) => Promise<PdfInsert | null>;
  /** Citations found so far, shared by every note of the book. Without it `[@key]` stays as text. */
  cites?: FoundCitation[];
}

/** A citation and where it was written. */
export interface FoundCitation {
  group: CiteGroup;
  src: SourceRef;
}

/** A footnote definition, still as Markdown; `file` is set when it comes from an embedded note. */
export interface NoteDef {
  text: string;
  line: number;
  file?: string;
}

export interface ParsedNote {
  frontmatter: Record<string, unknown>;
  blocks: Block[];
  /** Footnote definitions by id, still as Markdown. */
  noteDefs: Map<string, NoteDef>;
}

export function splitFrontmatter(text: string): { frontmatter: Record<string, unknown>; body: string } {
  // Control characters (pasted from elsewhere, say) would print as empty boxes.
  const src = text.replace(/\r\n?/g, "\n").replace(/[\v\f]/g, " ").replace(/[^\P{Cc}\t\n]/gu, "");
  const m = /^---\n([\s\S]*?)\n(---|\.\.\.)[ \t]*(\n|$)/.exec(src);
  if (!m) return { frontmatter: {}, body: src };
  let frontmatter: Record<string, unknown> = {};
  // Invalid YAML counts as no frontmatter; the lines still stay blank below.
  try {
    const doc = parseDocument(m[1], { uniqueKeys: false });
    // toJS() can still throw, for instance on an alias bomb.
    const parsed: unknown = doc.errors.length ? null : doc.toJS();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) frontmatter = parsed as Record<string, unknown>;
  } catch {
    // Keep the empty frontmatter.
  }
  const blankLines = "\n".repeat(m[0].split("\n").length - 1);
  return { frontmatter, body: blankLines + src.slice(m[0].length) };
}

/** Apply `fn` to the parts of a line outside inline code spans. */
function outsideCode(line: string, fn: (s: string) => string): string {
  const parts = line.split(/(`+[^`]*`+)/);
  return parts.map((p, i) => (i % 2 === 1 ? p : fn(p))).join("");
}

let inlineNoteCounter = 0;

/** Rewrite Obsidian-only syntax into plain Markdown plus private-use placeholders. */
export function preprocess(body: string, noteDefs: Map<string, NoteDef>, warnings: BookWarning[] = [], file = "", cites?: FoundCitation[], firstLine = 1): string {
  const math = (latex: string, line: number): string => {
    const r = latexToMarkup(latex);
    if (r.unsupported.length) warnings.push({ message: `Formula set as plain text, not fully supported: ${r.unsupported.join(", ")}.`, src: { file, line } });
    return MATH_OPEN + r.text + MATH_CLOSE;
  };
  const lines = body.split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  let inComment = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    // A fence may sit inside a quote or callout ("> ```mermaid"); its lines are code there too.
    const fenceMatch = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null;
      out.push(line);
      continue;
    }
    if (fenceMatch && !inComment) {
      fence = fenceMatch[1];
      out.push(line);
      continue;
    }
    if (cites && !inComment && i + 1 < lines.length) {
      const joined = joinSplitCitations(line, lines[i + 1]);
      if (joined) {
        [line, lines[i + 1]] = joined;
        // An empty line would end the paragraph here, so it goes after the paragraph instead.
        if (joined[1] === "" && lines[i + 2]?.trim()) {
          lines.splice(i + 1, 1);
          let end = i + 1;
          while (end < lines.length && lines[end].trim()) end++;
          lines.splice(end, 0, "");
        }
      }
    }
    // Display math: $$ ... $$ on its own, possibly over several lines.
    const disp = /^\s*\$\$(.*)$/.exec(line);
    if (disp && !inComment) {
      let body = disp[1];
      let j = i;
      let closed = body.includes("$$");
      while (!closed && j + 1 < lines.length && j - i < 40) {
        j++;
        body += "\n" + lines[j];
        closed = lines[j].includes("$$");
      }
      const end = body.indexOf("$$");
      if (closed && body.slice(end + 2).trim() === "") {
        if (out.length && out[out.length - 1].trim() !== "") out.push("");
        out.push(math(body.slice(0, end), i + 1) + "{.center}");
        for (let k = i + 1; k <= j; k++) out.push("");
        // Text on the next line would join the formula and lose its centring.
        if (j + 1 < lines.length && lines[j + 1].trim() !== "") out.push("");
        i = j;
        continue;
      }
    }
    // %% comments %%, possibly spanning lines.
    // `50%%` in a code span is code, not the start of a comment.
    let kept = "";
    for (let k = 0; k < line.length; ) {
      if (line.startsWith("%%", k)) {
        inComment = !inComment;
        k += 2;
        continue;
      }
      if (!inComment && line[k] === "`") {
        const run = /^`+/.exec(line.slice(k))![0];
        const close = line.indexOf(run, k + run.length);
        if (close > 0) {
          kept += line.slice(k, close + run.length);
          k = close + run.length;
          continue;
        }
        kept += run;
        k += run.length;
        continue;
      }
      if (!inComment) kept += line[k];
      k++;
    }
    line = kept;
    // Footnote definitions (with indented continuation lines).
    const def = /^ {0,3}\[\^([^\]\s]+)\]:\s?(.*)$/.exec(line);
    if (def) {
      let text = def[2];
      let j = i + 1;
      while (j < lines.length && (/^( {2,}|\t)\S/.test(lines[j]) || (lines[j] === "" && /^( {4}|\t)\S/.test(lines[j + 1] ?? "")))) {
        text += "\n" + lines[j].replace(/^( {1,4}|\t)/, "");
        j++;
      }
      noteDefs.set(def[1], { text, line: i + 1 });
      for (let k = i; k < j; k++) out.push("");
      i = j - 1;
      continue;
    }
    line = outsideCode(line, (s) => {
      const text = s
        // Inline math $...$ (opening $ not before a space, closing $ not before a digit). No lookbehind:
        // one anywhere stops the whole plugin from loading on iPhones before iOS 16.4.
        .replace(/(^|[^\\$])\$\$?(?![\s$])((?:\\.|[^$\\\n])*?(?:\\[^\s\\]|[^$\\\n\s]))\$\$?(?!\d)/g, (_m, before: string, latex: string) => before + math(latex, i + 1))
        // HTML comments on one line, except page-break markers.
        .replace(/<!--(?!\s*page-?break\s*-->)[\s\S]*?-->/gi, "")
        // Inline footnotes ^[text], which may hold links and wikilinks of their own.
        .replace(/\^\[/g, INLINE_NOTE)
        .replace(/\uE0F0((?:\[\[[^\]\n]*\]\]|\[[^\]\n]*\]|[^\]\uE0F0])+)\]/g, (_m, text: string) => {
          const id = `inline-${++inlineNoteCounter}`;
          noteDefs.set(id, { text, line: i + 1 });
          return NOTE_OPEN + id + NOTE_CLOSE;
        })
        .replace(/\uE0F0/g, "^[")
        .replace(/\[\^([^\]\s]+)\]/g, (_m, id: string) => NOTE_OPEN + id + NOTE_CLOSE)
        // Embeds: images become Markdown images, notes become transclusion placeholders.
        .replace(/!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, target: string, alias: string | undefined) => {
          const t = target.trim();
          if (IMAGE_EXT.test(t.split("#")[0])) {
            // `![[img.png|300]]`, `![[img.png|alt|300x200]]`: Markdown's `![alt|300](img.png)` keeps both.
            const { alt, size } = imageAlias(alias ?? "");
            return `![${alt.replace(/[[\]|]/g, "")}${size ? `${SIZE_MARK}${size}` : ""}](<${t}>)`;
          }
          return EMBED_OPEN + t + EMBED_CLOSE;
        })
        // Wikilinks show what Obsidian shows: their alias, or the note name, and a heading after " > ".
        .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, target: string, alias: string | undefined) => wikilinkText(target, alias))
        // ==highlights== are drafting marks, not book formatting.
        .replace(/==([^=\n]+)==/g, "$1")
        // Block ids at the end of a line.
        .replace(/\s\^[A-Za-z0-9-]+\s*$/, "");
      if (!cites) return text;
      return replaceCitations(text, (group) => CITE_OPEN + (cites.push({ group, src: { file, line: firstLine + i } }) - 1) + CITE_CLOSE);
    });
    out.push(line);
  }
  return out.join("\n");
}

/**
 * The text Obsidian's reading view shows for `[[target|alias]]`: the alias, else the note name with each
 * heading after " > " (`[[Note#Part#Sub]]` → "Note > Part > Sub", `[[#Part]]` → "Part"). A block id
 * (`#^abc`) is an address, not words, so only the note name shows.
 */
export function wikilinkText(target: string, alias?: string): string {
  // In a table the alias pipe is written `\|`, which leaves a backslash at the end of the target.
  const a = alias?.trim();
  if (a) return a;
  const [note, ...rest] = target.replace(/\\$/, "").split("#");
  const name = (note.split("/").pop() ?? note).replace(/\.md$/i, "").trim();
  const headings = rest.map((h) => h.trim()).filter((h) => h && !h.startsWith("^"));
  if (!headings.length) return name || rest.join("#").trim();
  return [name, ...headings].filter(Boolean).join(" > ");
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  shy: "­",
  copy: "©",
  reg: "®",
  trade: "™",
  thinsp: " ",
  ensp: " ",
  emsp: " ",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Split text on formula markers into runs; formula runs carry `math` so typography leaves them alone. */
function mathRuns(text: string, base: InlineStyle): Inline[] {
  if (!text.includes(MATH_OPEN)) return [{ kind: "text", text, style: base }];
  const out: Inline[] = [];
  let style: InlineStyle = base;
  let inMath = false;
  let buf = "";
  const emit = () => {
    if (buf) out.push({ kind: "text", text: buf, style: inMath ? { ...style, math: true } : style });
    buf = "";
  };
  for (const ch of text) {
    const next = (change: () => void) => {
      emit();
      change();
    };
    if (ch === MATH_OPEN) next(() => (inMath = true));
    else if (ch === MATH_CLOSE) next(() => ((inMath = false), (style = base)));
    else if (!inMath) buf += ch;
    else if (ch === MATH_SUP_OPEN) next(() => (style = { ...style, sup: true }));
    else if (ch === MATH_SUB_OPEN) next(() => (style = { ...style, sub: true }));
    else if (ch === MATH_SUP_CLOSE) next(() => (style = { ...style, sup: false }));
    else if (ch === MATH_SUB_CLOSE) next(() => (style = { ...style, sub: false }));
    else if (ch === MATH_IT_OPEN) next(() => (style = { ...style, italic: !base.italic }));
    else if (ch === MATH_IT_CLOSE) next(() => (style = { ...style, italic: base.italic }));
    else buf += ch;
  }
  emit();
  return out;
}

function textInlines(text: string, style: InlineStyle): Inline[] {
  const out: Inline[] = [];
  const parts = decodeEntities(text).split(new RegExp(`${NOTE_OPEN}([^${NOTE_CLOSE}]+)${NOTE_CLOSE}`));
  parts.forEach((p, i) => {
    if (i % 2 === 1) out.push({ kind: "noteRef", noteId: p });
    else if (p) out.push(...mathRuns(p, style));
  });
  return out;
}

function convertInline(tokens: Token[] | undefined, style: InlineStyle, out: Inline[]): void {
  if (!tokens) return;
  for (const t of tokens) {
    switch (t.type) {
      case "text":
      case "escape": {
        const tt = t as Tokens.Text;
        if (tt.tokens && tt.tokens.length) convertInline(tt.tokens, style, out);
        else out.push(...textInlines(tt.text, style));
        break;
      }
      case "strong":
        convertInline((t as Tokens.Strong).tokens, { ...style, bold: true }, out);
        break;
      case "em":
        convertInline((t as Tokens.Em).tokens, { ...style, italic: !style.italic }, out);
        break;
      case "del":
        convertInline((t as Tokens.Del).tokens, { ...style, strike: true }, out);
        break;
      case "codespan":
        out.push({ kind: "text", text: decodeEntities((t as Tokens.Codespan).text), style: { ...style, code: true } });
        break;
      case "br":
        out.push({ kind: "break" });
        break;
      case "link": {
        const l = t as Tokens.Link;
        convertInline(l.tokens, { ...style, href: l.href }, out);
        break;
      }
      case "image":
        // Inline images inside running text are not supported in print; keep the alt text (without a size).
        out.push(...textInlines(imageAlias((t as Tokens.Image).text).alt, style));
        break;
      case "html": {
        const h = (t as Tokens.HTML).text.trim().toLowerCase();
        if (/^<br\s*\/?>$/.test(h)) out.push({ kind: "break" });
        else if (h === "<sup>") style = { ...style, sup: true };
        else if (h === "</sup>") style = { ...style, sup: false };
        else if (h === "<sub>") style = { ...style, sub: true };
        else if (h === "</sub>") style = { ...style, sub: false };
        else if (h === "<i>" || h === "<em>" || h === "<cite>") style = { ...style, italic: true };
        else if (h === "</i>" || h === "</em>" || h === "</cite>") style = { ...style, italic: false };
        else if (h === "<b>" || h === "<strong>") style = { ...style, bold: true };
        else if (h === "</b>" || h === "</strong>") style = { ...style, bold: false };
        else if (/^<span[^>]*(small-?caps|class="sc")/.test(h)) style = { ...style, smallCaps: true };
        else if (h === "</span>") style = { ...style, smallCaps: false };
        break;
      }
      default: {
        const anyT = t as { tokens?: Token[]; text?: string };
        if (anyT.tokens) convertInline(anyT.tokens, style, out);
        else if (anyT.text) out.push(...textInlines(anyT.text, style));
      }
    }
  }
}

export function inlinesOf(tokens: Token[] | undefined): Inline[] {
  const out: Inline[] = [];
  convertInline(tokens, {}, out);
  // Merge adjacent text runs with identical style.
  const merged: Inline[] = [];
  for (const i of out) {
    const last = merged[merged.length - 1];
    if (i.kind === "text" && last?.kind === "text" && JSON.stringify(last.style) === JSON.stringify(i.style)) {
      merged[merged.length - 1] = { ...last, text: last.text + i.text };
    } else merged.push(i);
  }
  return merged;
}

export const SCENE_BREAK_TEXT = /^\s*(\*\s*){3,}$|^\s*[#⁂❦❧☙◆§~]\s*$|^\s*(\*|#|~)(\s+\2){2,}\s*$/;
export const PAGE_BREAK_TEXT = /^\s*(\\pagebreak|\\newpage|<!--\s*page-?break\s*-->|<div[^>]*page-break-(before|after):\s*always[^>]*>\s*<\/div>)\s*$/i;

function plain(inlines: Inline[]): string {
  return inlines.map((i) => (i.kind === "text" ? i.text : i.kind === "break" ? "\n" : "")).join("");
}

function makeImage(tok: Tokens.Image, ctx: ParseContext): ImageRef {
  let target = tok.href.trim();
  try {
    target = decodeURI(target);
  } catch {
    // Keep the raw href.
  }
  const { alt, size } = imageAlias(decodeEntities(tok.text ?? ""));
  const width = size ? Number(size.split("x")[0]) || undefined : undefined;
  const decorative = /^(decorative|-)$/i.test(alt);
  const external = /^[a-z]+:\/\//i.test(target);
  const path = external ? "" : ctx.resolve(target.split("#")[0], ctx.file) ?? "";
  return {
    path,
    target,
    alt: decorative ? "" : alt,
    caption: tok.title ? decodeEntities(tok.title) : undefined,
    decorative,
    ...(width ? { width } : {}),
  };
}

/** Obsidian's image size: the last `|`-part of the alt text when it is `300` or `300x200` (CSS pixels). */
export function imageAlias(text: string): { alt: string; size: string } {
  const parts = text.split(/[|\uE0F5]/);
  const last = parts[parts.length - 1].trim();
  const size = /^\d+(x\d+)?$/.test(last) ? last : "";
  if (size) parts.pop();
  return { alt: parts.join("|").trim(), size };
}

async function convertBlocks(tokens: Token[], ctx: ParseContext, baseLine: number): Promise<Block[]> {
  const blocks: Block[] = [];
  let line = baseLine;
  for (const t of tokens) {
    const src: SourceRef = { file: ctx.file, line };
    const raw = (t as { raw?: string }).raw ?? "";
    await convertBlock(t, ctx, src, blocks);
    line += (raw.match(/\n/g) ?? []).length;
  }
  return blocks;
}

async function convertBlock(t: Token, ctx: ParseContext, src: SourceRef, blocks: Block[]): Promise<void> {
  switch (t.type) {
    case "space":
    case "def":
      return;
    case "hr":
      blocks.push({ kind: "sceneBreak", id: ctx.nextId(), src });
      return;
    case "heading": {
      const h = t as Tokens.Heading;
      const inlines = inlinesOf(h.tokens);
      if (!plain(inlines).trim() || SCENE_BREAK_TEXT.test(h.raw.trim())) {
        // A lone "#" or "# # #" line is a scene break in many manuscripts.
        blocks.push({ kind: "sceneBreak", id: ctx.nextId(), src });
        return;
      }
      blocks.push({ kind: "heading", id: ctx.nextId(), level: h.depth, inlines, src });
      return;
    }
    case "code": {
      const c = t as Tokens.Code;
      blocks.push({ kind: "code", id: ctx.nextId(), text: c.text, src, ...(c.lang ? { lang: c.lang } : {}) });
      return;
    }
    case "html": {
      const h = (t as Tokens.HTML).text;
      if (PAGE_BREAK_TEXT.test(h.trim())) blocks.push({ kind: "pageBreak", id: ctx.nextId(), src });
      else if (h.trim()) ctx.warnings.push({ message: "Raw HTML block skipped (only page-break markers are supported).", src });
      return;
    }
    case "blockquote": {
      const bq = t as Tokens.Blockquote;
      const inner = await convertBlocks(bq.tokens, ctx, src.line);
      // Obsidian callouts: drop the [!type] marker, keep the title (or the type name) as a bold line.
      const first = inner[0];
      let callout = false;
      if (first?.kind === "paragraph" && first.inlines[0]?.kind === "text") {
        const lead = first.inlines[0];
        const m = /^\[!(\w+)\][+-]?[ \t]*([^\n]*)\n?/.exec(lead.text);
        if (m) {
          callout = true;
          const remaining = lead.text.slice(m[0].length);
          const restInlines = [...(remaining ? [{ ...lead, text: remaining }] : []), ...first.inlines.slice(1)];
          const replacement: Block[] = [];
          // Like Obsidian: with no title, the callout type (capitalised) is its title, so every callout reads the same way.
          const title = m[2].trim() || m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
          replacement.push({ kind: "paragraph", id: ctx.nextId(), inlines: [{ kind: "text", text: title, style: { bold: true } }], src });
          if (plain(restInlines).trim()) replacement.push({ ...first, inlines: restInlines.filter((x, i) => !(i === 0 && x.kind === "break")) });
          inner.splice(0, 1, ...replacement);
        }
      }
      blocks.push({ kind: "blockquote", id: ctx.nextId(), blocks: inner, src, ...(callout ? { callout } : {}) });
      return;
    }
    case "list": {
      const l = t as Tokens.List;
      const items: Block[][] = [];
      let line = src.line;
      for (const item of l.items) {
        // A task's checkbox is drawn by the list, not printed as text.
        const tokens = item.task ? item.tokens.filter((x) => x.type !== "checkbox") : item.tokens;
        items.push(await convertBlocks(tokens, ctx, line));
        line += (item.raw.match(/\n/g) ?? []).length;
      }
      const tasks = l.items.some((it) => it.task) ? l.items.map((it) => (it.task ? !!it.checked : null)) : undefined;
      blocks.push({ kind: "list", id: ctx.nextId(), ordered: l.ordered, start: typeof l.start === "number" ? l.start : 1, items, src, ...(tasks ? { tasks } : {}) });
      return;
    }
    case "table": {
      const tb = t as Tokens.Table;
      blocks.push({
        kind: "table",
        id: ctx.nextId(),
        header: tb.header.map((c) => inlinesOf(c.tokens)),
        rows: tb.rows.map((r) => r.map((c) => inlinesOf(c.tokens))),
        align: tb.align,
        src,
      });
      return;
    }
    case "paragraph":
    case "text": {
      const p = t as Tokens.Paragraph;
      const raw = p.text.trim();
      if (PAGE_BREAK_TEXT.test(raw)) {
        blocks.push({ kind: "pageBreak", id: ctx.nextId(), src });
        return;
      }
      if (SCENE_BREAK_TEXT.test(raw)) {
        blocks.push({ kind: "sceneBreak", id: ctx.nextId(), src });
        return;
      }
      const embed = new RegExp(`^${EMBED_OPEN}([^${EMBED_CLOSE}]+)${EMBED_CLOSE}$`).exec(raw);
      if (embed) {
        await transclude(embed[1], ctx, src, blocks);
        return;
      }
      const toks = (p.tokens ?? []).filter((x) => !(x.type === "text" && !(x as Tokens.Text).text.trim()));
      if (toks.length === 1 && toks[0].type === "image") {
        const image = makeImage(toks[0] as Tokens.Image, ctx);
        if (!image.path) ctx.warnings.push({ message: `Image not found: ${image.target}`, src });
        blocks.push({ kind: "image", id: ctx.nextId(), image, src });
        return;
      }
      if (toks.some((x) => x.type === "image")) {
        ctx.warnings.push({ message: "Images inside a line of text are not supported; put the image on its own line.", src });
      }
      const inlines = inlinesOf(p.tokens);
      if (!plain(inlines).trim() && !inlines.some((i) => i.kind === "noteRef")) return;
      // `{.center}` or `{.right}` at the very end sets the alignment and is not printed.
      const align = /\{\.(center|right)\}$/.exec(raw)?.[1] as "center" | "right" | undefined;
      if (align) {
        const last = inlines[inlines.length - 1];
        if (last?.kind === "text") inlines[inlines.length - 1] = { ...last, text: last.text.replace(/\s*\{\.(center|right)\}$/, "") };
        if (!plain(inlines).trim()) return;
      }
      blocks.push({ kind: "paragraph", id: ctx.nextId(), inlines, src, ...(align ? { align } : {}) });
      return;
    }
    default:
      return;
  }
}

let embedCounter = 0;

function renameNoteRefs(blocks: Block[], rename: (id: string) => string): void {
  const fix = (inlines: Inline[]) => inlines.map((i) => (i.kind === "noteRef" ? { ...i, noteId: rename(i.noteId) } : i));
  for (const b of blocks) {
    if (b.kind === "paragraph" || b.kind === "heading") b.inlines = fix(b.inlines);
    else if (b.kind === "blockquote") renameNoteRefs(b.blocks, rename);
    else if (b.kind === "list") b.items.forEach((it) => renameNoteRefs(it, rename));
    else if (b.kind === "table") {
      b.header = b.header.map(fix);
      b.rows = b.rows.map((r) => r.map(fix));
    }
  }
}

/** A PDF in the text: a boxed (callout) line with its file name, since its pages are not printed. */
export function pdfNotice(path: string, id: string, src: SourceRef): Block {
  const name = path.split("/").pop() ?? path;
  const para: Block = { kind: "paragraph", id: `${id}p`, inlines: [{ kind: "text", text: `PDF file: ${name}`, style: {} }], src };
  return { kind: "blockquote", id, blocks: [para], src, callout: true };
}

async function transclude(target: string, ctx: ParseContext, src: SourceRef, blocks: Block[]): Promise<void> {
  const depth = ctx.depth ?? 0;
  const [note, heading] = target.split("#");
  const path = ctx.resolve(note, ctx.file);
  if (!path) {
    ctx.warnings.push({ message: `Embedded note not found: ${target}`, src });
    return;
  }
  // ![[Report.pdf]]: a PDF has no text to print, so it shows as a boxed line with its name.
  if (/\.pdf$/i.test(path)) {
    const insert = await ctx.pdfInsert?.(path);
    if (insert) {
      const box = pdfNotice(path, ctx.nextId(), src);
      if (box.kind === "blockquote") box.pdf = insert;
      blocks.push(box);
      return;
    }
    ctx.warnings.push({ message: `${target} is a PDF: it shows in the book as a box with its name, and its pages are not printed.`, src });
    blocks.push(pdfNotice(path, ctx.nextId(), src));
    return;
  }
  // Audio, video, canvases and bases have no text to print.
  if (!/\.md$/i.test(path)) {
    ctx.warnings.push({ message: `Only notes and PNG or JPEG images can be embedded in a book; ${target} was left out.`, src });
    return;
  }
  if (depth >= 4) {
    ctx.warnings.push({ message: `Embeds nested too deeply at ${target}`, src });
    return;
  }
  let text = await ctx.readNote(path);
  // ![[Note#^id]] embeds the one block marked ^id; its note's footnote definitions come along.
  const blockId = heading?.trim().startsWith("^") ? heading.trim().slice(1) : "";
  if (blockId) {
    const block = blockText(text, blockId);
    if (block === null) {
      ctx.warnings.push({ message: `Block ^${blockId} not found in ${note}`, src });
      return;
    }
    const defs = text.split("\n").filter((l) => /^\[\^[^\]\s]+\]:/.test(l));
    text = [block, "", ...defs].join("\n");
  }
  const parsed = await parseMarkdown(text, { ...ctx, file: path, depth: depth + 1 });
  let inner = parsed.blocks;
  // The embedded note's footnotes come along, renamed so its [^1] can't take the host note's.
  if (ctx.noteDefs && parsed.noteDefs.size) {
    const prefix = `embed${++embedCounter}-`;
    for (const [id, def] of parsed.noteDefs) ctx.noteDefs.set(prefix + id, { ...def, file: def.file ?? path });
    renameNoteRefs(inner, (id) => (parsed.noteDefs.has(id) ? prefix + id : id));
  }
  if (heading && !blockId) {
    const start = inner.findIndex((b) => b.kind === "heading" && plain(b.inlines).trim().toLowerCase() === heading.trim().toLowerCase());
    if (start < 0) {
      ctx.warnings.push({ message: `Heading "${heading}" not found in ${note}`, src });
      return;
    }
    const level = (inner[start] as { level: number }).level;
    let end = inner.findIndex((b, i) => i > start && b.kind === "heading" && b.level <= level);
    if (end < 0) end = inner.length;
    inner = inner.slice(start + 1, end);
  }
  blocks.push(...inner);
}

/**
 * The Markdown of the block marked `^id` in a note, as Obsidian finds it: the list item or the paragraph whose last
 * line ends with ` ^id`, or the block just above a line that is only `^id` (a table, a quote, a list). Null if none.
 */
export function blockText(note: string, id: string): string | null {
  const lines = note.split("\n");
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const own = new RegExp(`^\\s*\\^${esc}\\s*$`);
  const tail = new RegExp(`\\s\\^${esc}\\s*$`);
  const blockUp = (end: number) => {
    let start = end;
    while (start > 0 && lines[start - 1].trim() !== "" && !/^#{1,6}\s/.test(lines[start - 1])) start--;
    return lines.slice(start, end + 1).join("\n");
  };
  for (let i = 0; i < lines.length; i++) {
    if (own.test(lines[i])) {
      let end = i - 1;
      while (end >= 0 && lines[end].trim() === "") end--;
      return end >= 0 ? blockUp(end) : null;
    }
    if (tail.test(lines[i])) {
      const item = /^(\s*)([-*+]|\d+[.)])\s/.exec(lines[i]);
      if (item) return lines[i].slice(item[1].length);
      return blockUp(i);
    }
  }
  return null;
}

function smartenBlocks(blocks: Block[], lang: string): void {
  for (const b of blocks) {
    if (b.kind === "paragraph" || b.kind === "heading") b.inlines = smartenInlines(b.inlines, lang);
    else if (b.kind === "blockquote") smartenBlocks(b.blocks, lang);
    else if (b.kind === "list") b.items.forEach((it) => smartenBlocks(it, lang));
    else if (b.kind === "table") {
      b.header = b.header.map((c) => smartenInlines(c, lang));
      b.rows = b.rows.map((r) => r.map((c) => smartenInlines(c, lang)));
    } else if (b.kind === "image") {
      b.image.caption = b.image.caption ? plain(smartenInlines([{ kind: "text", text: b.image.caption, style: {} }], lang)) : undefined;
    }
  }
}

export async function parseMarkdown(text: string, ctx: ParseContext): Promise<ParsedNote> {
  const { frontmatter, body } = splitFrontmatter(text);
  const noteDefs = new Map<string, NoteDef>();
  const md = preprocess(body, noteDefs, ctx.warnings, ctx.file, ctx.cites);
  const tokens = new Lexer({ gfm: true, breaks: false }).lex(md);
  const blocks = await convertBlocks(tokens, { ...ctx, noteDefs }, 1);
  if (ctx.smart) smartenBlocks(blocks, ctx.lang);
  return { frontmatter, blocks, noteDefs };
}

/** Parse a footnote definition (Markdown) into blocks. */
export async function parseNoteText(text: string, ctx: ParseContext, line: number): Promise<Block[]> {
  // Wikilinks, formulas, highlights and comments inside a note read as they do in the text.
  const tokens = new Lexer({ gfm: true }).lex(preprocess(text, new Map(), ctx.warnings, ctx.file, ctx.cites, line));
  const blocks = await convertBlocks(tokens, ctx, line);
  if (ctx.smart) smartenBlocks(blocks, ctx.lang);
  return blocks;
}

export { plain as plainText };
