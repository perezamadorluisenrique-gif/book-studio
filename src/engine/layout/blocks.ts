// Block content → vertical material: paragraph lines, headings, scene breaks,
// quotes, lists, code, images, tables, chapter openers and endnotes.

import { chapterLabel } from "../i18n";
import { formatPages, type IndexEntry } from "../index-terms";
import type { Block, Chapter, ImageAsset, Inline, Note, PdfInsert, SourceRef } from "../model";
import { ornamentHeight, scaleOps, type VectorOrnament } from "../ornaments";
import { isVector, noteScale, type Theme, type TextStyle } from "../themes";
import type { Align, ParagraphSetter, SetOptions, SetParagraph } from "./inline";
import { NO_BREAK, offsetDraw, type VBox, type VItem } from "./paginate";
import { fromTextStyle, type RunStyle, type Styler } from "./style";
import type { Draw, LayoutWarning, PathDraw, TextDraw } from "./types";

/** Obsidian's readable line length (`--file-line-width`), against which an image's set width is a share. */
export const OBSIDIAN_LINE_PX = 700;

export interface FlowEnv {
  styler: Styler;
  setter: ParagraphSetter;
  theme: Theme;
  lang: string;
  bodySize: number;
  leading: number;
  /** Text block size in points. */
  width: number;
  capacity: number;
  hyphenate: boolean;
  images: Map<string, ImageAsset>;
  noteNumber: (id: string) => number | undefined;
  warn: (w: LayoutWarning) => void;
  /** Where the baseline of a body line sits in its slot, when it is not the one of `bodySize` (facing pages of two sizes share one). */
  baseline?: number;
  /** Facing pages: a paragraph may be set several lines longer or shorter, to stand level with its translation. */
  facing?: boolean;
}

/** On facing pages: how many lines a paragraph may gain or lose, and how much its type may grow or shrink for it, which the eye doesn't catch. */
const FACING_LINES = 3;
const FACING_SIZES = [1, 1.01, 1.02];
/** How far its word spaces may open, against `VARIANT_TOLERANCE` on ordinary pages. */
const FACING_TOLERANCE = 1.7;

interface ParaState {
  noIndent: boolean;
  leadIn: number;
  dropCap: boolean;
  /** Callouts: later paragraphs stay flush left too. */
  flat?: boolean;
}

interface Frame {
  left: number;
  width: number;
  base: RunStyle;
  /** Inside a list or quote: no drop caps, no first-line indents for the first paragraph. */
  nested: boolean;
}

export class FlowBuilder {
  readonly base: RunStyle;
  /** Baseline offset of a body line within its slot. */
  readonly baseline: number;

  constructor(private env: FlowEnv) {
    this.base = { family: env.theme.body.family, size: env.bodySize, oldstyle: env.theme.body.oldstyle, tracking: (env.theme.body.tracking ?? 0) * env.bodySize || undefined, boldForItalic: env.theme.easy || undefined };
    this.baseline = env.baseline ?? Math.round(env.bodySize * 0.74 * 100) / 100;
  }

  get L(): number {
    return this.env.leading;
  }

  get width(): number {
    return this.env.width;
  }

  get capacity(): number {
    return this.env.capacity;
  }

  style(ts: TextStyle): RunStyle {
    return fromTextStyle(ts, this.env.theme.body.oldstyle);
  }

  /** Height of a line of display type, rounded up to whole body lines. */
  slotHeight(size: number): number {
    return this.L * Math.max(1, Math.ceil((size * 1.15) / this.L - 0.01));
  }

  // ── Text helpers ───────────────────────────────────────────────

  drawsFor(set: SetParagraph, lineIndex: number, left: number, baseline: number): Draw[] {
    const line = set.lines[lineIndex];
    const draws: Draw[] = [];
    for (const p of line.pieces) {
      draws.push({ kind: "text", x: left + p.x, y: baseline + p.dy, text: p.text, face: p.face, size: p.size, tracking: p.tracking || undefined, scale: p.scale, ...(p.ref ? { link: { ref: p.ref, w: p.width } } : {}) });
      if (p.strike) {
        const y = baseline + p.dy - p.size * 0.28;
        draws.push({ kind: "rule", x1: left + p.x, y1: y, x2: left + p.x + p.width, y2: y, width: p.size * 0.05 });
      }
    }
    return draws;
  }

  /** Lines of a set paragraph as boxes, with widow and orphan control. */
  lineBoxes(set: SetParagraph, opts: { left: number; blockId: string; src?: SourceRef; height?: number; baseline?: number; keepWithNext?: boolean; keepTogether?: boolean; body?: boolean }): VBox[] {
    const h = opts.height ?? this.L;
    const b = opts.baseline ?? this.baseline;
    const n = set.lines.length;
    const boxes: VBox[] = [];
    for (let k = 0; k < n; k++) {
      const draws = this.drawsFor(set, k, opts.left, b);
      if (k === 0 && set.dropCap) {
        const dc = set.dropCap;
        draws.push({ kind: "text", x: opts.left, y: b + (dc.lines - 1) * h, text: dc.text, face: dc.face, size: dc.size });
      }
      const line = k + 1;
      let breakAfter = 0;
      if (line === n) breakAfter = opts.keepWithNext ? NO_BREAK : 0;
      else if (opts.keepTogether || line < 2 || n - line < 2) breakAfter = NO_BREAK;
      if (set.dropCap && line < set.dropCap.lines) breakAfter = NO_BREAK;
      if (set.lines[k].overfull) {
        this.env.warn({ severity: "warning", message: "A line is too long for the measure and sticks into the margin.", src: opts.src });
      }
      const box: VBox = { type: "box", height: h, draws, breakAfter, start: { blockId: opts.blockId, offset: set.lines[k].offset }, src: opts.src, notes: set.lines[k].notes.length ? set.lines[k].notes : undefined };
      if (opts.body) {
        box.q = { ratio: set.lines[k].ratio, hyphen: set.lines[k].hyphenated };
        box.para = line;
        box.paraLines = n;
      }
      boxes.push(box);
    }
    return boxes;
  }

  setText(inlines: Inline[], style: RunStyle, width: number, align: Align): SetParagraph {
    return this.env.setter.set(inlines, style, { width, align, hyphenate: false, balance: true, noteNumber: this.env.noteNumber });
  }

  /** One line of plain text, positioned within `width`. */
  /** A drawn ornament centred (or left-aligned) in a frame, with its middle `cy` points below the top of the box. */
  vectorDraw(o: VectorOrnament, align: "left" | "center", left: number, width: number, cy: number): PathDraw {
    const x = align === "left" ? left : left + (width - o.width) / 2;
    return { kind: "path", ops: scaleOps(o.path, o.width, x, cy - ornamentHeight(o) / 2), fill: [0, 0, 0] };
  }

  textLine(text: string, style: RunStyle, width: number, align: "left" | "center" | "right", baseline: number, left = 0): TextDraw[] {
    const parts = this.env.styler.parts(text, style);
    const total = parts.reduce((s, p) => s + this.env.styler.partWidth(p), 0);
    let x = left + (align === "center" ? (width - total) / 2 : align === "right" ? width - total : 0);
    const out: TextDraw[] = [];
    for (const p of parts) {
      out.push({ kind: "text", x, y: baseline, text: p.text, face: p.face, size: p.size, tracking: p.tracking || undefined });
      x += this.env.styler.partWidth(p);
    }
    return out;
  }

  textWidth(text: string, style: RunStyle): number {
    return this.env.styler.width(text, style);
  }

  // ── Chapters ───────────────────────────────────────────────────

  opener(chapter: Chapter): VItem[] {
    const { theme, lang } = this.env;
    const L = this.L;
    const items: VItem[] = [];
    const strut = (height: number): VBox => ({ type: "box", height, draws: [], breakAfter: NO_BREAK });
    let sink = Math.round((theme.chapter.sink * this.env.capacity) / L) * L;
    const pic = this.openerPicture(chapter);
    // The picture sits in the sink, so the title stays where the style puts it unless the picture is taller.
    if (pic) sink = Math.max(L, sink - pic.height);
    items.push({ ...strut(sink), start: { blockId: chapter.id, offset: 0 }, src: chapter.src });
    if (pic) items.push(pic);
    const ch = theme.chapter;
    if (chapter.number !== undefined && ch.label.show) {
      const ls = this.style(ch.label.style);
      const h = this.slotHeight(ls.size);
      const align = ch.title.align === "left" ? "left" : "center";
      items.push({ type: "box", height: h, draws: this.textLine(chapterLabel(chapter.number, lang, ch.label.format, ch.label.prefix), ls, this.env.width, align, h - (L - this.baseline)), breakAfter: NO_BREAK });
      items.push(strut(L));
    }
    const ts = this.style(ch.title);
    const set = this.setText(chapter.title, ts, this.env.width * (ch.title.align === "center" ? 0.85 : 1), ch.title.align === "center" ? "center" : "left");
    const h = this.slotHeight(ts.size);
    const left = ch.title.align === "center" ? this.env.width * 0.075 : 0;
    for (const box of this.lineBoxes(set, { left, blockId: chapter.id, height: h, baseline: h - (L - this.baseline), keepWithNext: true, keepTogether: true })) {
      box.start = undefined;
      items.push(box);
    }
    if (chapter.subtitle) {
      const ss: RunStyle = { ...ts, size: ts.size * 0.6, italic: !ts.italic, bold: false, caps: "none", uppercase: false, tracking: 0 };
      const sh = this.slotHeight(ss.size);
      const sub = this.setText([{ kind: "text", text: chapter.subtitle, style: {} }], ss, this.env.width * 0.85, ch.title.align === "center" ? "center" : "left");
      for (const box of this.lineBoxes(sub, { left, blockId: chapter.id, height: sh, baseline: sh - (L - this.baseline), keepWithNext: true, keepTogether: true })) {
        box.start = undefined;
        items.push(box);
      }
    }
    if (ch.ornament) {
      const align = ch.title.align === "left" ? "left" : "center";
      if (isVector(ch.ornament)) items.push({ type: "box", height: 2 * L, draws: [this.vectorDraw(ch.ornament, align, 0, this.env.width, L)], breakAfter: NO_BREAK });
      else {
        const os: RunStyle = { family: ch.ornament.family, size: ch.ornament.size };
        items.push({ type: "box", height: 2 * L, draws: this.textLine(ch.ornament.glyph, os, this.env.width, align, L + os.size * 0.3), breakAfter: NO_BREAK });
      }
    }
    items.push(strut(ch.spaceAfter * L));
    return items;
  }

  /** The picture that opens a chapter: up to 70 % of the measure and 30 % of the page, centred, with a line of air under it. */
  private openerPicture(chapter: Chapter): VBox | null {
    const ref = chapter.openerImage;
    const asset = ref?.path ? this.env.images.get(ref.path) : undefined;
    // A missing or unreadable picture was reported when the book was loaded.
    if (!ref || !asset) return null;
    const L = this.L;
    let w = this.env.width * 0.7;
    let h = (w * asset.height) / asset.width;
    const maxH = this.env.capacity * 0.3;
    if (h > maxH) {
      w *= maxH / h;
      h = maxH;
    }
    const ppi = asset.width / (w / 72);
    if (ppi < 300) this.env.warn({ severity: "warning", message: `${ref.target} opens the chapter “${chapter.titleText}” at ${Math.round(ppi)} ppi; KDP recommends at least 300. Use an image at least ${Math.ceil((w / 72) * 300)} pixels wide.`, src: chapter.src });
    const total = Math.ceil((h + L * 0.6) / L) * L;
    const draws: Draw[] = [{ kind: "image", x: (this.env.width - w) / 2, y: (total - h) / 2, w, h, path: asset.path, alt: ref.decorative ? "" : ref.alt }];
    return { type: "box", height: total, draws, breakAfter: NO_BREAK };
  }

  /** `marks`, when given, collects where each block of the chapter starts in the result. */
  chapterBody(chapter: Chapter, opts: { dropCap: boolean; marks?: number[] }): VItem[] {
    const frame: Frame = { left: 0, width: this.env.width, base: this.base, nested: false };
    const state: ParaState = { noIndent: true, leadIn: this.env.theme.firstParagraph.leadInWords, dropCap: opts.dropCap && this.env.theme.firstParagraph.dropCap > 0 };
    return this.blocks(chapter.blocks, frame, state, opts.marks);
  }

  /** The endnotes for one chapter, under a subheading. */
  notesFor(chapter: Chapter, headingId: string, heading: string, level = 3): VItem[] {
    const items: VItem[] = [];
    items.push(...this.heading([{ kind: "text", text: heading, style: {} }], level, headingId, chapter.src, { left: 0, width: this.env.width, base: this.base, nested: false }));
    for (const note of chapter.notes) items.push(...this.note(note));
    return items;
  }

  /**
   * A footnote set for the foot of a page: its height and draws relative to its
   * top-left. A note longer than `maxLines` is cut there and reported.
   */
  footnote(note: Note, maxLines: number): { height: number; draws: Draw[]; cut: boolean } {
    const items = this.note(note);
    const draws: Draw[] = [];
    let y = 0;
    let lines = 0;
    let cut = false;
    for (const it of items) {
      if (it.type === "newpage") continue;
      if (it.type === "box") {
        if (lines >= maxLines) {
          cut = true;
          continue;
        }
        lines++;
        for (const d of it.draws) draws.push(offsetDraw(d, 0, y));
      }
      y += it.height;
    }
    return { height: y, draws, cut };
  }

  /**
   * The index as lines in one column: an entry, its pages, and its sub-entries
   * indented below, with wrapped lines hanging under the first.
   */
  indexItems(entries: IndexEntry[], width: number, seeWord: string): VItem[] {
    const items: VItem[] = [];
    const size = this.env.bodySize * 0.9;
    const base: RunStyle = { ...this.base, size };
    const hang = size * 1.2;
    const line = (text: string, indent: number, blockId: string) => {
      const set = this.env.setter.set([{ kind: "text", text, style: {} }], base, { width: width - indent - hang, align: "left", hyphenate: false });
      const boxes = this.lineBoxes(set, { left: indent + hang, blockId });
      // The first line hangs out to the indent; the rest sit one hang further in.
      if (boxes[0]) boxes[0].draws = boxes[0].draws.map((d) => (d.kind === "text" ? { ...d, x: d.x - hang } : d));
      boxes.forEach((b, i) => (b.breakAfter = i === boxes.length - 1 ? 0 : NO_BREAK));
      items.push(...boxes);
    };
    entries.forEach((e, n) => {
      const pages = formatPages(e.pages);
      const text = e.see && !pages ? `${e.main}, ${seeWord} ${e.see}` : pages ? `${e.main}, ${pages}` : e.main;
      line(text, 0, `index-${n}`);
      // An entry keeps its first line with its sub-entries.
      if (e.subs.length) (items[items.length - 1] as VBox).breakAfter = NO_BREAK;
      for (const s of e.subs) line(`${s.sub}, ${formatPages(s.pages)}`, hang, `index-${n}`);
    });
    return items;
  }

  /** An entry of the bibliography: flush left, its other lines indented, with some air after it. */
  private entry(inlines: Inline[], id: string, blockId: string, src: SourceRef, frame: Frame): VItem[] {
    const hang = this.env.bodySize * 1.8;
    const set = this.env.setter.set(inlines, frame.base, { width: frame.width - hang, align: "left", indent: -hang, hyphenate: false, noteNumber: this.env.noteNumber });
    const boxes = this.lineBoxes(set, { left: frame.left + hang, blockId, src });
    const first = boxes[0]?.draws.find((d): d is TextDraw => d.kind === "text");
    if (first) first.anchor = id;
    return [...boxes, { type: "space", height: this.L * 0.5 }];
  }

  /** Line height of the notes, which are set smaller than the text. */
  get noteLeading(): number {
    return this.L * noteScale(this.env.theme, this.env.bodySize);
  }

  /** The builder of the notes: the same page with smaller type and lines closer together. */
  private noteBuilder?: FlowBuilder;

  note(note: Note): VItem[] {
    const { env } = this;
    const scale = noteScale(env.theme, env.bodySize);
    this.noteBuilder ??= new FlowBuilder({ ...env, bodySize: env.bodySize * scale, leading: this.noteLeading, baseline: env.baseline && env.baseline * scale });
    return this.noteBuilder.numberedNote(note);
  }

  private numberedNote(note: Note): VItem[] {
    const hang = this.env.bodySize * 1.8;
    const base = this.base;
    const frame: Frame = { left: hang, width: this.env.width - hang, base, nested: true };
    const items = this.blocks(note.blocks, frame, { noIndent: true, leadIn: 0, dropCap: false });
    const first = items.find((i): i is VBox => i.type === "box");
    if (first) {
      first.draws.push(...this.textLine(`${note.number}.`, { ...base, oldstyle: false }, hang - this.env.bodySize * 0.5, "right", this.baseline));
      first.start = { blockId: note.id, offset: 0 };
    }
    return items;
  }

  // ── Blocks ─────────────────────────────────────────────────────

  private blocks(blocks: Block[], frame: Frame, state: ParaState, marks?: number[]): VItem[] {
    const items: VItem[] = [];
    const L = this.L;
    const { theme } = this.env;
    blocks.forEach((b, idx) => {
      marks?.push(items.length);
      switch (b.kind) {
        case "paragraph": {
          if (b.entry) {
            items.push(...this.entry(b.inlines, b.entry, b.id, b.src, frame));
            state.noIndent = true;
            break;
          }
          if (theme.body.blockParagraphs && idx > 0) items.push({ type: "space", height: L * 0.5 });
          const indent = theme.body.blockParagraphs || state.noIndent || b.align ? 0 : theme.body.indent * this.env.bodySize;
          const setOpts: SetOptions = {
            width: frame.width,
            align: b.align ?? (theme.body.justify ? "justify" : "left"),
            indent,
            hyphenate: this.env.hyphenate && theme.body.hyphenate,
            dropCap: state.dropCap && !frame.nested && !b.align ? { lines: theme.firstParagraph.dropCap, family: theme.firstParagraph.dropCapFamily ?? theme.body.family, leading: L } : undefined,
            leadInWords: frame.nested ? 0 : state.leadIn,
            noteNumber: this.env.noteNumber,
            micro: theme.body.justify && !b.align,
          };
          const set = this.env.setter.set(b.inlines, frame.base, setOpts);
          const lineOpts = { left: frame.left, blockId: b.id, src: b.src, body: true };
          const boxes = this.lineBoxes(set, lineOpts);
          if (theme.body.justify && !b.align && boxes.length) {
            // The page builder may ask for this paragraph in one line more or less to fill a page.
            const cache = new Map<number, VBox[] | null>();
            const variant = this.env.setter.variants(b.inlines, frame.base, setOpts);
            const resize = (delta: number): SetParagraph | null => {
              for (const size of FACING_SIZES) {
                const v = this.env.setter.variants(b.inlines, { ...frame.base, size: frame.base.size * (delta > 0 ? size : 1 / size) }, setOpts)(set.lines.length + delta, FACING_TOLERANCE);
                if (v) return v;
              }
              return null;
            };
            const inLines = (delta: number): VBox[] | null => {
              if (!cache.has(delta)) {
                const v = this.env.facing ? resize(delta) : variant(set.lines.length + delta);
                const alt = v ? this.lineBoxes(v, lineOpts) : null;
                if (alt?.length) alt[0].group = this.env.facing && Math.abs(delta) < FACING_LINES ? { size: alt.length, alt: (more) => inLines(delta + more) } : { size: alt.length, alt: () => null, adjusted: true };
                cache.set(delta, alt?.length ? alt : null);
              }
              return cache.get(delta) ?? null;
            };
            boxes[0].group = { size: boxes.length, alt: inLines };
          }
          items.push(...boxes);
          state.noIndent = !!state.flat;
          state.leadIn = 0;
          state.dropCap = false;
          break;
        }
        case "heading": {
          items.push(...this.heading(b.inlines, Math.max(2, b.level), b.id, b.src, frame));
          state.noIndent = true;
          state.dropCap = false;
          break;
        }
        case "sceneBreak": {
          const sb = theme.sceneBreak;
          const draws = isVector(sb) ? [this.vectorDraw(sb, "center", frame.left, frame.width, L)] : sb.glyph ? this.textLine(sb.glyph, { family: sb.family, size: sb.size }, frame.width, "center", L + sb.size * 0.3, frame.left) : [];
          items.push({
            type: "box",
            height: 2 * L,
            draws,
            breakAfter: NO_BREAK,
            start: { blockId: b.id, offset: 0 },
            src: b.src,
          });
          state.noIndent = true;
          state.leadIn = theme.firstParagraph.leadInWords;
          break;
        }
        case "pageBreak":
          items.push({ type: "newpage" });
          state.noIndent = true;
          break;
        case "blockquote": {
          if (b.pdf) {
            items.push(...this.pdfPages(b.pdf, b.id, b.src, frame));
            state.noIndent = true;
            break;
          }
          const indent = theme.blockquote.indent * this.env.bodySize;
          items.push({ type: "space", height: L * 0.5 });
          const inner: Frame = { left: frame.left + indent, width: frame.width - 2 * indent, base: theme.blockquote.italic ? { ...frame.base, italic: !frame.base.italic } : frame.base, nested: true };
          items.push(...this.blocks(b.blocks, inner, { noIndent: true, leadIn: 0, dropCap: false, flat: b.callout }));
          items.push({ type: "space", height: L * 0.5 });
          state.noIndent = true;
          break;
        }
        case "list": {
          const indent = this.env.bodySize * 1.8;
          if (!frame.nested) items.push({ type: "space", height: L * 0.5 });
          b.items.forEach((blocks, n) => {
            const inner: Frame = { left: frame.left + indent, width: frame.width - indent, base: frame.base, nested: true };
            const its = this.blocks(blocks, inner, { noIndent: true, leadIn: 0, dropCap: false });
            const first = its.find((i): i is VBox => i.type === "box");
            const task = b.tasks?.[n];
            if (first && task != null) first.draws.push(...this.checkbox(task, frame.left + indent - this.env.bodySize * 1.25, this.baseline));
            else if (first) {
              const marker = b.ordered ? `${b.start + n}.` : "•";
              first.draws.push(...this.textLine(marker, { ...frame.base, oldstyle: false }, indent - this.env.bodySize * 0.5, "right", this.baseline, frame.left));
            }
            items.push(...its);
          });
          if (!frame.nested) items.push({ type: "space", height: L * 0.5 });
          state.noIndent = true;
          break;
        }
        case "code":
          items.push(...this.code(b.text, b.id, b.src, frame));
          state.noIndent = true;
          break;
        case "image":
          items.push(...this.image(b, frame));
          state.noIndent = true;
          break;
        case "table":
          items.push(...this.table(b, frame));
          state.noIndent = true;
          break;
      }
    });
    return items;
  }

  /** A task's box, drawn (no bundled font has ☐ and ☑), with a tick when it is done; `baseline` is the text's. */
  private checkbox(done: boolean, x: number, baseline: number): Draw[] {
    const s = this.env.bodySize * 0.62;
    const top = baseline - s;
    const line = Math.max(0.5, this.env.bodySize * 0.05);
    const draws: Draw[] = [{ kind: "rect", x, y: top, w: s, h: s, stroke: [0, 0, 0], strokeWidth: line }];
    if (done) {
      draws.push({ kind: "path", ops: [["M", x + s * 0.2, top + s * 0.52], ["L", x + s * 0.42, top + s * 0.76], ["L", x + s * 0.82, top + s * 0.22]], stroke: [0, 0, 0], strokeWidth: line * 1.6 });
    }
    return draws;
  }

  private heading(inlines: Inline[], level: number, id: string, src: SourceRef | undefined, frame: Frame): VItem[] {
    const ts = level <= 2 ? this.env.theme.heading2 : this.env.theme.heading3;
    const rs = this.style(ts);
    const h = this.slotHeight(rs.size);
    const set = this.setText(inlines, rs, frame.width, ts.align);
    const boxes = this.lineBoxes(set, { left: frame.left, blockId: id, src, height: h, baseline: h - (this.L - this.baseline), keepWithNext: true, keepTogether: true });
    // The space above a heading may grow, so a page that would end short reaches the foot.
    return [{ type: "space", height: this.L, stretch: this.L * 1.5 }, ...boxes];
  }

  private code(text: string, id: string, src: SourceRef | undefined, frame: Frame): VItem[] {
    const L = this.L;
    const indent = this.env.bodySize;
    const style: RunStyle = { family: "inconsolata", size: this.env.bodySize * 0.85 };
    const charW = this.textWidth("0", style);
    const maxChars = Math.max(10, Math.floor((frame.width - indent) / charW));
    const items: VItem[] = [{ type: "space", height: L * 0.5 }];
    let offset = 0;
    for (const raw of text.replace(/\t/g, "    ").split("\n")) {
      let line = raw;
      let lineOffset = offset;
      do {
        const cut = codeCut(line, maxChars);
        const chunk = line.slice(0, cut);
        line = line.slice(cut);
        items.push({ type: "box", height: L, draws: chunk ? this.textLine(chunk, style, frame.width, "left", this.baseline, frame.left + indent) : [], breakAfter: 0, start: { blockId: id, offset: lineOffset }, src });
        lineOffset += chunk.length;
      } while (line.length);
      offset += raw.length + 1;
    }
    items.push({ type: "space", height: L * 0.5 });
    return items;
  }

  /** A PDF's pages, one to a page of the book, each scaled to fit the text block (Pro). */
  private pdfPages(pdf: PdfInsert, id: string, src: SourceRef | undefined, frame: Frame): VItem[] {
    const H = this.env.capacity;
    const items: VItem[] = [{ type: "newpage" }];
    pdf.pages.forEach((p, k) => {
      const scale = Math.min(frame.width / p.width, H / p.height);
      const w = p.width * scale;
      const h = p.height * scale;
      const draw: Draw = { kind: "image", x: frame.left + (frame.width - w) / 2, y: (H - h) / 2, w, h, path: pdf.path, alt: "", pdfPage: k };
      items.push({ type: "box", height: H, draws: [draw], breakAfter: 0, start: { blockId: id, offset: k }, src }, { type: "newpage" });
    });
    return items;
  }

  private image(b: Extract<Block, { kind: "image" }>, frame: Frame): VItem[] {
    const L = this.L;
    const asset = b.image.path ? this.env.images.get(b.image.path) : undefined;
    // Missing, unreadable and unsupported images were reported when the book was loaded.
    if (!asset) return [];
    // Fill the measure unless that would push resolution below 150 ppi; a drawn diagram keeps its own size.
    // A width set in Obsidian (`![[img.png|300]]`) keeps its share of Obsidian's 700-pixel reading line.
    // A landscape diagram is turned a quarter: its height becomes the width it takes on the page.
    const turned = !!b.image.landscape && !asset.orientation;
    const across = turned ? asset.height : asset.width;
    const along = turned ? asset.width : asset.height;
    let w = b.image.width ? Math.min(frame.width, (b.image.width / OBSIDIAN_LINE_PX) * frame.width) : Math.min(frame.width, (across / (asset.ppi ?? 150)) * 72);
    let h = (w * along) / across;
    const maxH = this.env.capacity * (turned ? 0.9 : 0.75);
    if (h > maxH) {
      w *= maxH / h;
      h = maxH;
    }
    const ppi = across / (w / 72);
    if (ppi < 300) {
      this.env.warn({ severity: "warning", message: `${b.image.target} prints at ${Math.round(ppi)} ppi; KDP recommends at least 300.`, src: b.src });
    }
    const draws: Draw[] = [];
    let captionH = 0;
    if (b.image.caption) {
      const cs: RunStyle = { ...frame.base, size: this.env.bodySize * 0.85, italic: !frame.base.italic };
      const set = this.setText([{ kind: "text", text: b.image.caption, style: {} }], cs, frame.width * 0.9, "center");
      captionH = set.lines.length * L;
      set.lines.forEach((_, k) => draws.push(...this.drawsFor(set, k, frame.left + frame.width * 0.05, 0)));
    }
    const total = Math.ceil((h + captionH + L * 0.6) / L) * L;
    const top = (total - h - captionH) / 2;
    draws.forEach((d, i) => {
      if (d.kind === "text") draws[i] = { ...d, y: d.y + top + h + this.baseline + L * 0.3 };
    });
    draws.unshift({ kind: "image", x: frame.left + (frame.width - w) / 2, y: top, w, h, path: asset.path, alt: b.image.alt, ...(turned ? { turned } : {}) });
    return [{ type: "box", height: total, draws, breakAfter: 0, start: { blockId: b.id, offset: 0 }, src: b.src }];
  }

  private table(b: Extract<Block, { kind: "table" }>, frame: Frame): VItem[] {
    const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
    if (!cols) return [];
    const { size, widths, breakable } = this.tableColumns(b, frame, cols);
    const L = this.L * (size / (this.env.bodySize * 0.88));
    const body: RunStyle = { ...frame.base, size };
    const head: RunStyle = { ...body, bold: true };
    const pad = size * 0.6;
    const rowBox = (cells: Inline[][], st: RunStyle, isHead: boolean): VBox => {
      const sets = widths.map((w, i) => {
        const cell = cells[i] ?? [];
        const room = w - pad;
        const set = (c: Inline[]) => this.env.setter.set(c, st, { width: room, align: b.align[i] ?? "left", noteNumber: this.env.noteNumber });
        if (!breakable[i]) return set(cell);
        // The words are measured in the cell's plain face; bold or code is wider, so try again more eagerly if a line still sticks out.
        let out: SetParagraph | undefined;
        for (const share of [1, 0.6, 0]) {
          out = set(breakAnywhere(cell, (word) => this.textWidth(word, st) > room * share));
          if (!out.lines.some((l) => l.overfull)) break;
        }
        return out!;
      });
      const lines = Math.max(1, ...sets.map((s) => s.lines.length));
      const draws: Draw[] = [];
      let x = frame.left;
      sets.forEach((s, i) => {
        s.lines.forEach((_, k) => draws.push(...this.drawsFor(s, k, x + pad / 2, this.baseline + k * L + L * 0.25)));
        x += widths[i];
      });
      const height = lines * L + L * 0.5;
      if (isHead) draws.push({ kind: "rule", x1: frame.left, y1: height - L * 0.1, x2: frame.left + frame.width, y2: height - L * 0.1, width: 0.6 });
      const notes = sets.flatMap((st) => st.lines.flatMap((l) => l.notes));
      return { type: "box", height, draws, breakAfter: isHead ? NO_BREAK : 0, start: { blockId: b.id, offset: 0 }, src: b.src, notes: notes.length ? notes : undefined };
    };
    const items: VItem[] = [{ type: "space", height: L * 0.5 }];
    const top: VBox = { type: "box", height: L * 0.25, draws: [{ kind: "rule", x1: frame.left, y1: L * 0.125, x2: frame.left + frame.width, y2: L * 0.125, width: 0.8 }], breakAfter: NO_BREAK };
    items.push(top);
    if (b.header.length) items.push(rowBox(b.header, head, true));
    b.rows.forEach((r, i) => {
      const box = rowBox(r, body, false);
      if (i === b.rows.length - 1) box.breakAfter = NO_BREAK;
      items.push(box);
    });
    items.push({ type: "box", height: L * 0.25, draws: [{ kind: "rule", x1: frame.left, y1: L * 0.125, x2: frame.left + frame.width, y2: L * 0.125, width: 0.8 }], breakAfter: 0 });
    items.push({ type: "space", height: L * 0.5 });
    return items;
  }

  /**
   * Column widths for a table that never lets one cell run into the next. Each column gets at least its
   * longest word; what is left goes to the columns with the most text. When even the longest words don't fit,
   * the table is set smaller (down to about 72 % of its usual size), and as a last resort the words that are
   * still too long may break anywhere.
   */
  private tableColumns(b: Extract<Block, { kind: "table" }>, frame: Frame, cols: number): { size: number; widths: number[]; breakable: boolean[] } {
    const W = frame.width;
    const first = this.env.bodySize * 0.88;
    const sizes = [first, first * 0.92, first * 0.84, Math.max(6, first * 0.76)];
    const lineWidth = (s: SetParagraph) => Math.max(0, ...s.lines.map((l) => l.pieces.reduce((m, p) => Math.max(m, p.x + p.width), 0)));
    let natural: number[] = [];
    let min: number[] = [];
    let size = first;
    let pad = 0;
    for (size of sizes) {
      const body: RunStyle = { ...frame.base, size };
      const head: RunStyle = { ...body, bold: true };
      pad = size * 0.6;
      natural = new Array<number>(cols).fill(pad);
      min = new Array<number>(cols).fill(pad);
      const measure = (cells: Inline[][], st: RunStyle) =>
        cells.forEach((c, i) => {
          const set = (width: number) => lineWidth(this.env.setter.set(c, st, { width, align: "left", noteNumber: this.env.noteNumber }));
          natural[i] = Math.max(natural[i], set(1e6) + pad);
          min[i] = Math.max(min[i], set(0.01) + pad);
        });
      measure(b.header, head);
      b.rows.forEach((r) => measure(r, body));
      if (min.reduce((a, c) => a + c, 0) <= W) break;
    }
    const sum = (xs: number[]) => xs.reduce((a, c) => a + c, 0);
    let widths: number[];
    // One giant word (a URL, a chemical name) may not starve the other columns: past this, it breaks.
    const cap = Math.max(W / cols, W * 0.3);
    let breakable = min.map((m) => cols > 1 && m > cap);
    min = min.map((m) => (cols > 1 ? Math.min(m, cap) : m));
    if (sum(natural) <= W) {
      widths = natural.map((w) => w + (W - sum(natural)) / cols);
    } else if (sum(min) <= W) {
      const spare = W - sum(min);
      const want = natural.map((n, i) => n - min[i]);
      const total = sum(want);
      widths = min.map((m, i) => m + (total > 0 ? (spare * want[i]) / total : spare / cols));
    } else {
      // Even the longest words don't fit: share the width by the text each column holds, and let words break.
      const floor = size * 3 + pad;
      widths = natural.map((w) => Math.max(floor, (w / sum(natural)) * W));
      const scale = W / sum(widths);
      widths = widths.map((w) => w * scale);
      breakable = min.map((m, i) => breakable[i] || m > widths[i] + 0.01);
    }
    return { size, widths, breakable };
  }
}

/**
 * Where to wrap a line of code that is longer than `max` characters: after the last space, comma, semicolon or
 * opening bracket, or before a dot, in the last 40 % of the line; at `max` when there is none.
 */
export function codeCut(line: string, max: number): number {
  if (line.length <= max) return line.length;
  for (let i = max; i >= Math.ceil(max * 0.6); i--) {
    const before = line[i - 1];
    if (before === " " || before === "," || before === ";" || before === "(" || before === "[" || before === "{") return i;
    if (line[i] === "." && i > 0) return i;
  }
  return max;
}

/** The same cell text with a break opportunity (U+200B) after every letter of each word too wide for its column. */
function breakAnywhere(cell: Inline[], tooWide: (word: string) => boolean): Inline[] {
  return cell.map((i) => (i.kind === "text" ? { ...i, text: i.text.replace(/\S+/gu, (w) => (tooWide(w) ? [...w].join("\u200B") : w)) } : i));
}
