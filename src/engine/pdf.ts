// Print PDF writer. Glyph runs are shaped by the same fontkit code the layout
// measured with, then written as TJ arrays (kerning included) into subset
// CID fonts, so text stays selectable and searchable.

// Default import: the ES build exports only `default`, unlike its typings.
import fontkit from "@pdf-lib/fontkit";
import { PDFDict, PDFDocument, PDFName, type PDFEmbeddedPage, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { parseFaceKey, type FontFile, type FontSet } from "./fonts";
import { orientedMatrix } from "./images";
import { embedPdfPage } from "./pdf-pages";
import type { Book } from "./model";
import { gradientAxis, type Layout } from "./layout/types";

interface SubsetEmbedder {
  font: { layout(text: string, features?: string[]): { glyphs: FkGlyph[]; positions: { xAdvance: number }[] }; unitsPerEm: number };
  subset: { includeGlyph(g: number | FkGlyph): number };
  glyphs: GlyphRecord[];
  glyphIdMap: Map<number, number>;
  glyphCache: { invalidate(): void };
}

interface FkGlyph {
  id: number;
  codePoints: number[];
  advanceWidth: number;
}

interface GlyphRecord {
  id: number;
  codePoints: number[];
  advanceWidth: number;
}

export interface PdfOptions {
  /** Producer string, e.g. "Book Studio 0.1.0". */
  producer?: string;
  /** Document title, when it should not be the book's title (a cover, a sample). */
  title?: string;
  /** Text printed across every page, faintly: how a sample shows it is not for printing. */
  watermark?: string;
}

const fmt = (n: number) => (Math.abs(n) < 1e-6 ? "0" : String(Math.round(n * 1000) / 1000));

export async function writePdf(book: Book, layout: Layout, fonts: FontSet, opts: PdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const { meta } = book;
  doc.setTitle(opts.title ?? (meta.subtitle ? `${meta.title}: ${meta.subtitle}` : meta.title), { showInWindowTitleBar: true });
  if (meta.authors.length) doc.setAuthor(meta.authors.join(", "));
  if (meta.description) doc.setSubject(meta.description);
  if (meta.subjects.length) doc.setKeywords(meta.subjects);
  doc.setLanguage(meta.language);
  doc.setCreator(opts.producer ?? "Book Studio");
  doc.setProducer(opts.producer ?? "Book Studio");
  const now = new Date();
  doc.setCreationDate(now);
  doc.setModificationDate(now);

  const embedded = new Map<FontFile, PDFFont>();
  const fontFor = async (file: FontFile) => {
    let f = embedded.get(file);
    if (!f) {
      const bytes = fonts.bytes.get(file);
      if (!bytes) throw new Error(`Font not loaded: ${file}`);
      f = await doc.embedFont(bytes, { subset: true });
      embedded.set(file, f);
    }
    return f;
  };
  const pdfPageForms = new Map<string, PDFEmbeddedPage>();
  const images = new Map<string, PDFImage>();
  const imageFor = async (path: string) => {
    let img = images.get(path);
    if (!img) {
      const asset = book.images.get(path);
      if (!asset) return null;
      img = asset.mime === "image/png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes);
      images.set(path, img);
    }
    return img;
  };

  const W = layout.widthPt;
  const H = layout.heightPt;
  const b = layout.bleedPt;
  const pageW = W + b;
  const pageH = H + 2 * b;

  const anchors = new Map<string, [PDFPage, number]>();
  const links: { page: PDFPage; ref: string; rect: [number, number, number, number] }[] = [];

  for (const lp of layout.pages) {
    const page = doc.addPage([pageW, pageH]);
    const offX = lp.recto ? 0 : b;
    if (b > 0) page.setBleedBox(0, 0, pageW, pageH);
    page.setTrimBox(offX, b, W, H);
    const fontNames = new Map<FontFile, string>();
    const imageNames = new Map<string, string>();
    const ops: string[] = [];
    let shadingCount = 0;
    let alphaCount = 0;
    let inText = false;
    let curFont = "";
    let curSize = -1;
    let curTc = 0;
    let curColor = "";
    const endText = () => {
      if (inText) ops.push("ET");
      inText = false;
    };
    for (const d of lp.draws) {
      if (d.kind === "text") {
        if (!d.text) continue;
        if (d.anchor) anchors.set(d.anchor, [page, H + b - d.y + d.size]);
        if (d.link) {
          const x = d.x + offX;
          const y = H + b - d.y;
          const last = links[links.length - 1];
          // The words of a citation are drawn one by one; on one line they are one link.
          if (last?.page === page && last.ref === d.link.ref && Math.abs(last.rect[1] - (y - d.size * 0.25)) < 0.01 && x >= last.rect[0] && x - last.rect[2] < d.size) last.rect[2] = x + d.link.w;
          else links.push({ page, ref: d.link.ref, rect: [x, y - d.size * 0.25, x + d.link.w, y + d.size * 0.8] });
        }
        const { file, features } = parseFaceKey(d.face);
        const font = await fontFor(file);
        let name = fontNames.get(file);
        if (!name) {
          name = page.node.newFontDictionary(file, font.ref).asString();
          fontNames.set(file, name);
        }
        if (!inText) {
          ops.push("BT");
          inText = true;
          curFont = "";
          curSize = -1;
          curTc = 0;
          curColor = "";
        }
        const color = d.color ? `${d.color.map(fmt).join(" ")} rg` : "0 g";
        if (color !== curColor) {
          ops.push(color);
          curColor = color;
        }
        if (curFont !== name || curSize !== d.size) {
          ops.push(`${name} ${fmt(d.size)} Tf`);
          curFont = name;
          curSize = d.size;
        }
        const tc = d.tracking ?? 0;
        if (tc !== curTc) {
          ops.push(`${fmt(tc)} Tc`);
          curTc = tc;
        }
        ops.push(`${matrix(d.angle, d.scale)} ${fmt(d.x + offX)} ${fmt(H + b - d.y)} Tm`);
        ops.push(`${tjArray(font, d.text, features)} TJ`);
      } else if (d.kind === "image" && d.pdfPage !== undefined) {
        // A page of an embedded PDF (Pro): drawn as a form scaled into the box.
        const bytes = book.pdfs?.get(d.path);
        const key = `${d.path}#${d.pdfPage}`;
        let emb = pdfPageForms.get(key);
        if (!emb && bytes) {
          emb = (await embedPdfPage(doc, bytes, d.pdfPage)) ?? undefined;
          if (emb) pdfPageForms.set(key, emb);
        }
        if (!emb) continue;
        endText();
        const name = page.node.newXObject("Pg", emb.ref).asString();
        ops.push("q", `${fmt(d.w / emb.width)} 0 0 ${fmt(d.h / emb.height)} ${fmt(d.x + offX)} ${fmt(H + b - d.y - d.h)} cm`, `${name} Do`, "Q");
      } else if (d.kind === "image") {
        const img = await imageFor(d.path);
        if (!img) continue;
        endText();
        let name = imageNames.get(d.path);
        if (!name) {
          name = page.node.newXObject("Im", img.ref).asString();
          imageNames.set(d.path, name);
        }
        ops.push("q");
        if (d.clip) ops.push(`${fmt(d.clip.x + offX)} ${fmt(H + b - d.clip.y - d.clip.h)} ${fmt(d.clip.w)} ${fmt(d.clip.h)} re W n`);
        const m = orientedMatrix(d.turned ? 6 : (book.images.get(d.path)?.orientation ?? 1), d.x + offX, H + b - d.y - d.h, d.w, d.h);
        ops.push(`${m.map(fmt).join(" ")} cm`, `${name} Do`, "Q");
      } else if (d.kind === "rect") {
        endText();
        const paint = d.fill && d.stroke ? "B" : d.fill ? "f" : "S";
        ops.push("q");
        if (d.opacity !== undefined && d.opacity < 1) {
          const ctx = doc.context;
          const resources = page.node.Resources();
          let table = resources?.lookupMaybe(PDFName.of("ExtGState"), PDFDict);
          if (resources && !table) {
            table = ctx.obj({});
            resources.set(PDFName.of("ExtGState"), table);
          }
          const gs = `GS${alphaCount++}`;
          table?.set(PDFName.of(gs), ctx.obj({ Type: "ExtGState", ca: Math.max(0, d.opacity), CA: Math.max(0, d.opacity) }));
          ops.push(`/${gs} gs`);
        }
        if (d.fill) ops.push(`${d.fill.map(fmt).join(" ")} rg`);
        if (d.stroke || !d.fill) ops.push(`${(d.stroke ?? [0, 0, 0]).map(fmt).join(" ")} RG`, `${fmt(d.strokeWidth ?? 0.5)} w`);
        if (d.dash?.length) ops.push(`[${d.dash.map(fmt).join(" ")}] 0 d`);
        ops.push(`${fmt(d.x + offX)} ${fmt(H + b - d.y - d.h)} ${fmt(d.w)} ${fmt(d.h)} re`, paint, "Q");
      } else if (d.kind === "path") {
        endText();
        const paint = d.fill && d.stroke ? "B" : d.fill ? "f" : "S";
        const path = d.ops.map((o) => (o[0] === "Z" ? "h" : o[0] === "C" ? `${fmt(o[1] + offX)} ${fmt(H + b - o[2])} ${fmt(o[3] + offX)} ${fmt(H + b - o[4])} ${fmt(o[5] + offX)} ${fmt(H + b - o[6])} c` : `${fmt(o[1] + offX)} ${fmt(H + b - o[2])} ${o[0] === "M" ? "m" : "l"}`));
        ops.push("q");
        if (d.fill) ops.push(`${d.fill.map(fmt).join(" ")} rg`);
        if (d.stroke || !d.fill) ops.push(`${(d.stroke ?? [0, 0, 0]).map(fmt).join(" ")} RG`, `${fmt(d.strokeWidth ?? 0.5)} w`);
        ops.push(...path, paint, "Q");
      } else if (d.kind === "gradient") {
        endText();
        const [x0, y0, x1, y1] = gradientAxis(d);
        const ctx = doc.context;
        const fn = ctx.register(ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: d.from, C1: d.to, N: 1 }));
        const shading = ctx.register(ctx.obj({ ShadingType: 2, ColorSpace: "DeviceRGB", Coords: [x0 + offX, H + b - y0, x1 + offX, H + b - y1], Function: fn, Extend: [true, true] }));
        const resources = page.node.Resources();
        let table = resources?.lookupMaybe(PDFName.of("Shading"), PDFDict);
        if (resources && !table) {
          table = ctx.obj({});
          resources.set(PDFName.of("Shading"), table);
        }
        const name = `Sh${shadingCount++}`;
        table?.set(PDFName.of(name), shading);
        ops.push("q", `${fmt(d.x + offX)} ${fmt(H + b - d.y - d.h)} ${fmt(d.w)} ${fmt(d.h)} re W n`, `/${name} sh`, "Q");
      } else {
        endText();
        ops.push("q", "0 G", `${fmt(d.width)} w`, `${fmt(d.x1 + offX)} ${fmt(H + b - d.y1)} m`, `${fmt(d.x2 + offX)} ${fmt(H + b - d.y2)} l`, "S", "Q");
      }
    }
    if (opts.watermark) {
      endText();
      ops.push(...(await watermarkOps(opts.watermark, page, fontFor, fontNames, W, H, offX, b)));
    }
    endText();
    const stream = doc.context.flateStream(ops.join("\n"));
    page.node.addContentStream(doc.context.register(stream));
  }
  // Citations link to their entry in the bibliography, only when asked: KDP wants print files without annotations.
  for (const l of book.pdfLinks ? links : []) {
    const to = anchors.get(l.ref);
    if (!to) continue;
    const annot = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: l.rect, Border: [0, 0, 0], F: 4, Dest: [to[0].ref, "XYZ", null, to[1], null] });
    l.page.node.addAnnot(doc.context.register(annot));
  }
  return doc.save({ useObjectStreams: true });
}

const matrix = (angle = 0, scale = 1) => {
  if (!angle) return `${fmt(scale)} 0 0 1`;
  const r = (angle * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c * scale, s * scale, -s, c].map(fmt).join(" ");
};

/** Light grey text across the page, inside the text area so it can't be trimmed away. */
async function watermarkOps(text: string, page: PDFPage, fontFor: (file: FontFile) => Promise<PDFFont>, fontNames: Map<FontFile, string>, W: number, H: number, offX: number, b: number): Promise<string[]> {
  const file: FontFile = "Montserrat-SemiBold";
  const font = await fontFor(file);
  let name = fontNames.get(file);
  if (!name) {
    name = page.node.newFontDictionary(file, font.ref).asString();
    fontNames.set(file, name);
  }
  const size = Math.min(W / (text.length * 0.42), 54);
  const width = font.widthOfTextAtSize(text, size);
  const angle = 35;
  const r = (angle * Math.PI) / 180;
  // Centre the string on the page by backing off half its length along the rotated baseline.
  const cx = offX + W / 2;
  const cy = H / 2 + b;
  const x = cx - (Math.cos(r) * width) / 2;
  const y = cy - (Math.sin(r) * width) / 2 - size * 0.3;
  const sid = tjArray(font, text, []);
  return ["BT", "0.78 g", `${name} ${fmt(size)} Tf`, `${matrix(angle)} ${fmt(x)} ${fmt(y)} Tm`, `${sid} TJ`, "ET"];
}

/** Shape `text` with the embedder's own font and encode it as a TJ array with kerning. */
function tjArray(font: PDFFont, text: string, features: string[]): string {
  const emb = (font as unknown as { embedder: SubsetEmbedder }).embedder;
  const run = emb.font.layout(text, features.length ? features : undefined);
  const upm = emb.font.unitsPerEm;
  const parts: string[] = [];
  let hex = "";
  run.glyphs.forEach((g, i) => {
    const sid = emb.subset.includeGlyph(g);
    if (!emb.glyphIdMap.has(g.id)) {
      emb.glyphs[sid - 1] = { id: g.id, codePoints: g.codePoints.length ? g.codePoints : [0xfffd], advanceWidth: g.advanceWidth };
      emb.glyphIdMap.set(g.id, sid);
    }
    hex += sid.toString(16).padStart(4, "0");
    const adjust = ((run.positions[i].xAdvance - g.advanceWidth) * 1000) / upm;
    if (Math.abs(adjust) > 0.01 && i < run.glyphs.length - 1) {
      parts.push(`<${hex}>`, fmt(-adjust));
      hex = "";
    }
  });
  emb.glyphCache.invalidate();
  if (hex) parts.push(`<${hex}>`);
  return `[${parts.join("")}]`;
}
