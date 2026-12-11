import PDFDocument from "pdfkit";
import SVGtoPDF from "svg-to-pdfkit";
import QRCode from "qrcode";
import bwipjs from "bwip-js";
import { loadBytes, sanitizeSvg, svgSize } from "./assets.js";
import { FALLBACK_BOLD, FALLBACK_NORMAL } from "./fallback-font.js";
import {
  PAGE_SIZES,
  type Band,
  type Block,
  type BlockOf,
  type BoxStyle,
  type Cell,
  type CellStyle,
  type CustomDocDefinition,
  type PageRule,
  type Style,
  type TextStyle,
  type Width,
} from "./schema.js";
import { fill, lookup, test, type FormatOptions, type Scope } from "./template.js";

type Doc = PDFKit.PDFDocument;
type PDFImage = { width: number; height: number };

// Fixed safety caps for untrusted templates.
const MAX_PAGES = 2000;
const MAX_BLOCKS = 200_000;
const MAX_IMAGE_PIXELS = 50_000_000;
/** Tallest page PDF allows; used while laying out an "auto" height page. */
const MAX_PAGE_HEIGHT = 14_400;

interface Ctx {
  doc: Doc;
  fmt: FormatOptions;
  styles: Record<string, Style>;
  fontKeys: Record<string, [string, string, string, string]>;
  images: Map<string, Promise<PDFImage>>;
  blocks: number;
  allowFiles: boolean;
  /** Font family names tried for characters the main font lacks. */
  fallbacks: string[];
  glyphs: Map<string, boolean>;
  warn(message: string): void;
}

/** A measured piece of content, ready to draw at any position. */
interface Laid {
  height: number;
  draw(x: number, y: number): void;
  /**
   * Split so the first part fits in `avail`; first is null when nothing fits. `atTop` means a fresh
   * page, where at least one line or row must be taken even if it is too tall, so the rest still flows.
   */
  split?(avail: number, atTop?: boolean): [Laid | null, Laid];
}

const EMPTY: Laid = { height: 0, draw() {} };
const TEXT_KEYS = [
  "font",
  "fontSize",
  "bold",
  "italic",
  "color",
  "align",
  "lineGap",
  "characterSpacing",
  "underline",
  "strike",
  "opacity",
] as const;
const STANDARD_FONTS: Record<string, [string, string, string, string]> = {
  Helvetica: ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"],
  Times: ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"],
  Courier: ["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"],
};

const defined = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
const pickText = (o: object): TextStyle =>
  defined(Object.fromEntries(TEXT_KEYS.map((k) => [k, (o as Record<string, unknown>)[k]]))) as TextStyle;

/** Named styles, then the block's own props. */
function own(ctx: Ctx, b: { style?: string | string[] }): Style & Record<string, unknown> {
  const named = [b.style ?? []].flat().map((n) => {
    const s = ctx.styles[n];
    if (!s) throw new Error(`Unknown style "${n}"`);
    return s;
  });
  return Object.assign({}, ...named, defined(b));
}

// ───────────── text ─────────────

const FALLBACK = ["_fallback", "_fallback-bold"] as const;

function fontKey(ctx: Ctx, ts: TextStyle, family = ts.font ?? "Helvetica"): string {
  const keys = STANDARD_FONTS[family] ?? ctx.fontKeys[family];
  if (!keys)
    throw new Error(`Unknown font "${family}". Add it to "fonts" or use Helvetica, Times or Courier.`);
  return keys[(ts.bold ? 1 : 0) + (ts.italic ? 2 : 0)]!;
}

function hasGlyph(ctx: Ctx, key: string, ch: string): boolean {
  const id = `${key}\0${ch}`;
  let ok = ctx.glyphs.get(id);
  if (ok === undefined) {
    ctx.doc.font(key);
    const f = (ctx.doc as unknown as { _font: { font: GlyphSource } })._font.font;
    const cp = ch.codePointAt(0)!;
    // Built-in fonts only cover WinAnsi; PDFKit maps anything else to a wrong glyph rather than .notdef.
    ok = f.hasGlyphForCodePoint
      ? f.hasGlyphForCodePoint(cp)
      : (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.includes(ch);
    ctx.glyphs.set(id, ok);
  }
  return ok;
}
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
type GlyphSource = { hasGlyphForCodePoint?(cp: number): boolean; characterToGlyph?(cp: number): string };

/**
 * Split text into runs by font: characters the style's font cannot draw (₹, ₦, ₩… in the built-in
 * fonts) use the document's fallbackFonts, then the bundled Noto Sans.
 */
function runs(ctx: Ctx, text: string, ts: TextStyle): { text: string; key: string }[] {
  const key = fontKey(ctx, ts);
  if (/^[\x20-\x7e]*$/.test(text)) return [{ text, key }];
  const chain = [...ctx.fallbacks.map((f) => fontKey(ctx, ts, f)), FALLBACK[ts.bold ? 1 : 0]];
  const out: { text: string; key: string }[] = [];
  for (const ch of text) {
    let k = /\s/.test(ch) || hasGlyph(ctx, key, ch) ? key : chain.find((c) => hasGlyph(ctx, c, ch));
    if (!k) {
      // No font has it: the fallback draws an empty box, which is better than a wrong letter.
      ctx.warn(`No font has a glyph for "${ch}"; add one with fallbackFonts`);
      k = chain.at(-1)!;
    }
    const last = out.at(-1);
    if (last?.key === k) last.text += ch;
    else out.push({ text: ch, key: k });
  }
  return out;
}

function measure(ctx: Ctx, text: string, ts: TextStyle): number {
  let w = 0;
  for (const r of runs(ctx, text, ts))
    w += ctx.doc
      .font(r.key, ts.fontSize ?? 10)
      .widthOfString(r.text, { characterSpacing: ts.characterSpacing ?? 0 });
  return w;
}

/** Greedy word wrap; words wider than the line are broken by character. */
function wrap(ctx: Ctx, text: string, width: number, ts: TextStyle): string[] {
  const w = (s: string) => measure(ctx, s, ts);
  const lines: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    let cur = "";
    for (const tok of para.split(/(\s+)/).filter(Boolean)) {
      if (/^\s+$/.test(tok) || w((cur + tok).trimEnd()) <= width + 0.01) {
        cur += tok;
        continue;
      }
      if (cur.trim()) lines.push(cur.trimEnd());
      cur = "";
      let acc = 0;
      for (const ch of tok) {
        const cw = w(ch);
        if (cur && acc + cw > width) {
          lines.push(cur);
          cur = "";
          acc = 0;
        }
        cur += ch;
        acc += cw;
      }
    }
    lines.push(cur.trimEnd());
  }
  return lines;
}

function layText(ctx: Ctx, text: string, width: number, ts: TextStyle, link?: string): Laid {
  const { doc } = ctx;
  const size = ts.fontSize ?? 10;
  doc.font(fontKey(ctx, ts), size);
  const lh = doc.currentLineHeight(true) + (ts.lineGap ?? 0);
  const ascent = ((doc as unknown as { _font: { ascender: number } })._font.ascender / 1000) * size;
  const all = wrap(ctx, text, width, ts);
  /** Draw on the shared alphabetic baseline so fallback glyphs line up with the main font. */
  const drawRuns = (s: string, x: number, baseline: number) => {
    for (const r of runs(ctx, s, ts)) {
      doc.font(r.key, size).text(r.text, x, baseline, {
        lineBreak: false,
        baseline: "alphabetic",
        characterSpacing: ts.characterSpacing ?? 0,
        underline: ts.underline,
        strike: ts.strike,
        link,
      });
      x += doc.widthOfString(r.text, { characterSpacing: ts.characterSpacing ?? 0 });
    }
  };
  const make = (lines: string[], endsParagraph: boolean): Laid => ({
    height: lines.length * lh,
    draw(x, y) {
      doc.save().fillColor(ts.color ?? "black");
      if (ts.opacity !== undefined) doc.opacity(ts.opacity);
      lines.forEach((line, i) => {
        const baseline = y + i * lh + ascent;
        const words = line.split(/ +/);
        if (ts.align === "justify" && (i < lines.length - 1 || !endsParagraph) && words.length > 1) {
          const ws = words.map((w) => measure(ctx, w, ts));
          const gap = (width - ws.reduce((a, b) => a + b, 0)) / (words.length - 1);
          let cx = x;
          words.forEach((w, j) => {
            drawRuns(w, cx, baseline);
            cx += ws[j]! + gap;
          });
          return;
        }
        const lw = measure(ctx, line, ts);
        drawRuns(
          line,
          x + (ts.align === "right" ? width - lw : ts.align === "center" ? (width - lw) / 2 : 0),
          baseline,
        );
      });
      doc.restore();
    },
    split(avail, atTop) {
      const k = Math.max(Math.floor(avail / lh + 1e-6), atTop ? 1 : 0);
      if (k <= 0) return [null, this];
      return [make(lines.slice(0, k), false), make(lines.slice(k), endsParagraph)];
    },
  });
  return make(all, true);
}

// ───────────── boxes ─────────────

const pads = (b: BoxStyle, d = 0) => ({
  t: b.paddingTop ?? d,
  r: b.paddingRight ?? d,
  b: b.paddingBottom ?? d,
  l: b.paddingLeft ?? d,
});

function paintBox(
  doc: Doc,
  x: number,
  y: number,
  w: number,
  h: number,
  b: BoxStyle & { fillColor?: string },
) {
  const bg = b.fillColor ?? b.backgroundColor;
  if (bg) doc.save().rect(x, y, w, h).fill(bg).restore();
  if (b.borderColor || b.borderWidth)
    doc
      .save()
      .lineWidth(b.borderWidth ?? 1)
      .rect(x, y, w, h)
      .stroke(b.borderColor ?? "black")
      .restore();
}

/** Add padding, background and border around content laid out at `width - padding`. */
function boxed(ctx: Ctx, inner: Laid, box: BoxStyle, width: number): Laid {
  const p = pads(box);
  if (!p.t && !p.r && !p.b && !p.l && !box.backgroundColor && !box.borderColor && !box.borderWidth)
    return inner;
  return {
    height: inner.height + p.t + p.b,
    draw(x, y) {
      paintBox(ctx.doc, x, y, width, this.height, box);
      inner.draw(x + p.l, y + p.t);
    },
    split:
      inner.split &&
      ((avail, atTop) => {
        const [a, b] = inner.split!(avail - p.t - p.b, atTop);
        return [a && boxed(ctx, a, box, width), boxed(ctx, b, box, width)];
      }),
  };
}

/** Column widths: fixed points, percentages, then "*" shares what is left. */
function resolveWidths(specs: Width[], total: number, gap: number, spaceBetween = false) {
  const avail = total - gap * (specs.length - 1);
  const fixed = specs.map((s) => (typeof s === "number" ? s : s === "*" ? 0 : (parseFloat(s) / 100) * avail));
  const stars = specs.filter((s) => s === "*").length;
  const left = avail - fixed.reduce((a, b) => a + b, 0);
  const widths = specs.map((s, i) => (s === "*" ? Math.max(0, left / stars) : fixed[i]!));
  if (spaceBetween && !stars && specs.length > 1 && left > 0) gap += left / (specs.length - 1);
  return { widths, gap };
}

/** Fit an intrinsic size to the requested width/height, never wider than `max`. */
function size(
  nat: { width: number; height: number },
  w: number | undefined,
  h: number | undefined,
  max: number,
) {
  const r = nat.width / nat.height || 1;
  if (w === undefined && h === undefined) w = Math.min(nat.width, max);
  if (w === undefined) w = h! * r;
  if (h === undefined) h = w / r;
  return { w, h };
}
const alignX = (align: string | undefined, avail: number, w: number) =>
  align === "right" ? avail - w : align === "center" ? (avail - w) / 2 : 0;

// ───────────── blocks ─────────────

type Entry = [Block, Scope];

/** Apply showIf and expand repeat blocks, yielding each block with its data scope. */
function* expand(blocks: Block[], scope: Scope): Generator<Entry> {
  for (const b of blocks) {
    if (!test(b.showIf, scope)) continue;
    if (b.type !== "repeat") {
      yield [b, scope];
      continue;
    }
    const items = lookup(scope, b.iterableKey);
    if (items === undefined || items === null) continue;
    if (!Array.isArray(items)) throw new Error(`repeat: "${b.iterableKey}" is not an array`);
    for (const [i, item] of items.entries())
      yield* expand(b.blocks, [...scope, { $index: i, $number: i + 1 }, item]);
  }
}

/** Lay out blocks one under another (not splittable). */
async function layStack(
  ctx: Ctx,
  blocks: Block[],
  scope: Scope,
  ts: TextStyle,
  width: number,
): Promise<Laid> {
  const parts: { laid: Laid; x: number; y: number; page?: boolean }[] = [];
  let y = 0;
  for (const [b, sc] of expand(blocks, scope)) {
    if (b.type === "pageBreak") continue;
    const ml = b.marginLeft ?? 0;
    const laid = await lay(ctx, b, sc, ts, width - ml - (b.marginRight ?? 0));
    if (b.absolutePosition) {
      parts.push({ laid, x: b.absolutePosition.x, y: b.absolutePosition.y, page: true });
      continue;
    }
    y += b.marginTop ?? 0;
    parts.push({ laid, x: ml, y });
    y += laid.height + (b.marginBottom ?? 0);
  }
  // absolutePosition is measured from the page corner, wherever the block sits.
  return {
    height: y,
    draw: (x, y0) => parts.forEach((p) => (p.page ? p.laid.draw(p.x, p.y) : p.laid.draw(x + p.x, y0 + p.y))),
  };
}

async function image(ctx: Ctx, src: string): Promise<PDFImage> {
  let p = ctx.images.get(src);
  if (!p) {
    p = loadBytes(src, ctx.allowFiles).then((buf) => {
      // openImage exists in PDFKit but is missing from @types/pdfkit.
      const img = (ctx.doc as unknown as { openImage(b: Buffer): PDFImage }).openImage(buf);
      if (img.width * img.height > MAX_IMAGE_PIXELS)
        throw new Error(`Image is larger than ${MAX_IMAGE_PIXELS} pixels`);
      return img;
    });
    ctx.images.set(src, p);
  }
  return p;
}

/** A grey "picture" icon (frame, sun, mountains) for images that are missing or failed to load. */
function drawPlaceholder(doc: Doc, x: number, y: number, w: number, h: number) {
  doc
    .save()
    .roundedRect(x, y, w, h, Math.min(w, h) * 0.06)
    .fill("#f3f4f6");
  const fw = Math.min(w, h * 1.25) * 0.6;
  const fh = fw * 0.8;
  const ox = x + (w - fw) / 2;
  const oy = y + (h - fh) / 2;
  const p = (px: number, py: number): [number, number] => [ox + px * fw, oy + py * fh];
  doc
    .lineWidth(fw * 0.07)
    .roundedRect(ox, oy, fw, fh, fw * 0.08)
    .stroke("#9ca3af");
  doc.circle(...p(0.3, 0.32), fw * 0.08).fill("#9ca3af");
  doc
    .polygon(p(0.14, 0.82), p(0.38, 0.5), p(0.5, 0.64), p(0.68, 0.38), p(0.86, 0.62), p(0.86, 0.82))
    .fill("#9ca3af")
    .restore();
}

function svgLaid(
  ctx: Ctx,
  svg: string,
  b: { width?: number; height?: number; align?: string },
  width: number,
  stretch: boolean,
): Laid {
  const { w, h } = size(svgSize(svg), b.width, b.height, width);
  return {
    height: h,
    draw: (x, y) =>
      SVGtoPDF(ctx.doc, svg, x + alignX(b.align, width, w), y, {
        width: w,
        height: h,
        preserveAspectRatio: stretch ? "none" : "xMidYMid meet",
        assumePt: true,
      }),
  };
}

async function lay(ctx: Ctx, b: Block, scope: Scope, parent: TextStyle, width: number): Promise<Laid> {
  if (++ctx.blocks > MAX_BLOCKS) throw new Error(`More than ${MAX_BLOCKS} blocks`);
  const f = (s: string) => fill(s, scope, ctx.fmt);
  const { doc } = ctx;
  switch (b.type) {
    case "text": {
      const st = own(ctx, b);
      const p = pads(st);
      return boxed(
        ctx,
        layText(ctx, f(b.text), width - p.l - p.r, { ...parent, ...pickText(st) }, b.link),
        st,
        width,
      );
    }
    case "stack": {
      const st = own(ctx, b);
      const p = pads(st);
      return boxed(
        ctx,
        await layStack(ctx, b.blocks, scope, { ...parent, ...pickText(st) }, width - p.l - p.r),
        st,
        width,
      );
    }
    case "image": {
      const src = f(b.src);
      let img: PDFImage | undefined;
      try {
        if (src) img = await image(ctx, src);
        else ctx.warn("image: no src given, drawing a placeholder");
      } catch (e) {
        if (b.placeholder === false) throw e;
        ctx.warn(`image: ${(e as Error).message}; drawing a placeholder`);
      }
      if (!img) {
        if (b.placeholder === false) return EMPTY;
        const { w, h } = size({ width: 80, height: 60 }, b.width, b.height, width);
        return { height: h, draw: (x, y) => drawPlaceholder(doc, x + alignX(b.align, width, w), y, w, h) };
      }
      const { w, h } = size(img, b.width, b.height, width);
      return {
        height: h,
        draw(x, y) {
          x += alignX(b.align, width, w);
          const fit = b.width !== undefined && b.height !== undefined ? (b.fit ?? "contain") : "stretch";
          if (fit === "stretch") doc.image(img as never, x, y, { width: w, height: h });
          else if (fit === "contain")
            doc.image(img as never, x, y, { fit: [w, h], align: "center", valign: "center" });
          else
            doc
              .save()
              .rect(x, y, w, h)
              .clip()
              .image(img as never, x, y, { cover: [w, h], align: "center", valign: "center" })
              .restore();
        },
      };
    }
    case "svg":
      return svgLaid(ctx, sanitizeSvg(f(b.svg)), b, width, false);
    case "barcode": {
      const value = f(b.value);
      if (!value) {
        ctx.warn("barcode: empty value, nothing drawn");
        return EMPTY;
      }
      const svg = bwipjs.toSVG({
        bcid: b.format ?? "code128",
        text: value,
        includetext: b.showText ?? true,
        textxalign: "center",
      });
      return svgLaid(ctx, svg, { height: 40, ...b }, width, b.width !== undefined);
    }
    case "qr": {
      const value = f(b.value);
      if (!value) {
        ctx.warn("qr: empty value, nothing drawn");
        return EMPTY;
      }
      const qr = QRCode.create(value, { errorCorrectionLevel: b.errorCorrection ?? "M" });
      const n = qr.modules.size;
      const s = b.size ?? 80;
      const cell = s / n;
      return {
        height: s,
        draw(x, y) {
          x += alignX(b.align, width, s);
          doc.save();
          // One rect per horizontal run, slightly overlapped, so viewers show no seams between modules.
          for (let r = 0; r < n; r++)
            for (let c = 0; c < n; c++) {
              if (!qr.modules.get(r, c)) continue;
              const start = c;
              while (c + 1 < n && qr.modules.get(r, c + 1)) c++;
              doc.rect(x + start * cell, y + r * cell, (c - start + 1) * cell, cell + 0.3);
            }
          doc.fill(b.color ?? "black").restore();
        },
      };
    }
    case "line": {
      const lw = b.lineWidth ?? 1;
      return {
        height: lw,
        draw(x, y) {
          doc
            .save()
            .lineWidth(lw)
            .moveTo(x, y + lw / 2)
            .lineTo(x + (b.width ?? width), y + lw / 2);
          if (b.dash) doc.dash(b.dash[0] ?? 3, { space: b.dash[1] ?? b.dash[0] ?? 3 });
          doc.stroke(b.color ?? "black").restore();
        },
      };
    }
    case "rect":
      return {
        height: b.height,
        draw(x, y) {
          const w = b.width ?? width;
          doc.save().lineWidth(b.borderWidth ?? 1);
          if (b.radius) doc.roundedRect(x, y, w, b.height, b.radius);
          else doc.rect(x, y, w, b.height);
          if (b.fillColor && b.borderColor) doc.fillAndStroke(b.fillColor, b.borderColor);
          else if (b.fillColor) doc.fill(b.fillColor);
          else doc.stroke(b.borderColor ?? "black");
          doc.restore();
        },
      };
    case "spacer":
      return { height: b.height, draw() {} };
    case "pageBreak":
    case "repeat":
      return EMPTY; // handled by expand() and flow()
    case "columns": {
      const ts = { ...parent, ...pickText(own(ctx, b)) };
      const specs = b.widths ?? b.columns.map(() => "*" as const);
      const { widths, gap } = resolveWidths(specs, width, b.columnGap ?? 10, b.mode === "spaceBetween");
      // shortcut: columns never split across pages; split long content into separate blocks.
      const cols = await Promise.all(b.columns.map((c, i) => layStack(ctx, c, scope, ts, widths[i] ?? 0)));
      return {
        height: Math.max(0, ...cols.map((c) => c.height)),
        draw(x, y) {
          for (const [i, c] of cols.entries()) {
            c.draw(x, y);
            x += (widths[i] ?? 0) + gap;
          }
        },
      };
    }
    case "signature": {
      const { align: _align, ...st } = pickText(own(ctx, b));
      return laySignature(ctx, b, scope, { ...parent, ...st }, width);
    }
    case "keyValueGrid":
      return layKeyValue(ctx, b, scope, { ...parent, ...pickText(own(ctx, b)) }, width);
    case "table":
      return layTable(ctx, b, scope, { ...parent, ...pickText(own(ctx, b)) }, width);
  }
}

function layKeyValue(ctx: Ctx, b: BlockOf<"keyValueGrid">, scope: Scope, ts: TextStyle, width: number): Laid {
  const f = (s: string) => fill(s, scope, ctx.fmt);
  const { widths, gap } = resolveWidths(
    b.columnWidths ?? b.columns.map(() => "*" as const),
    width,
    b.columnGap ?? 16,
  );
  const rowGap = b.rowGap ?? 4;
  const cols = b.columns.map((pairs, i) => {
    const cw = widths[i] ?? 0;
    const kw = Math.min(b.keyWidth ?? cw * 0.4, cw);
    let y = 0;
    const rows = pairs
      .filter((p) => test(p.showIf, scope))
      .map((p) => {
        const k = layText(ctx, f(p.key) + (b.separator ?? ""), kw, {
          ...ts,
          ...pickText(b.keyTextStyle ?? {}),
        });
        const v = layText(ctx, f(p.value), cw - kw, { ...ts, ...pickText(b.valueTextStyle ?? {}) });
        const row = { k, v, y };
        y += Math.max(k.height, v.height) + rowGap;
        return row;
      });
    return { rows, kw, height: Math.max(0, y - rowGap) };
  });
  return {
    height: Math.max(0, ...cols.map((c) => c.height)),
    draw(x, y) {
      for (const [i, c] of cols.entries()) {
        for (const r of c.rows) {
          r.k.draw(x, y + r.y);
          r.v.draw(x + c.kw, y + r.y);
        }
        x += (widths[i] ?? 0) + gap;
      }
    },
  };
}

async function laySignature(
  ctx: Ctx,
  b: BlockOf<"signature">,
  scope: Scope,
  ts: TextStyle,
  width: number,
): Promise<Laid> {
  const n = b.signatories.length;
  if (!n) return EMPTY;
  const f = (s?: string) => (s ? fill(s, scope, ctx.fmt) : "");
  const sw = Math.min(b.signatureWidth ?? 150, width / n);
  const ih = b.imageHeight ?? 40;
  const lw = b.lineWidth ?? 0.75;
  const tts: TextStyle = { ...ts, align: b.textAlign ?? "center" };
  const items = await Promise.all(
    b.signatories.map(async (s) => {
      let img: PDFImage | undefined;
      const src = f(s.image);
      if (src)
        try {
          img = await image(ctx, src);
        } catch (e) {
          ctx.warn(`signature: ${(e as Error).message}; leaving the space blank`);
        }
      const lines = [
        s.name && layText(ctx, f(s.name), sw, { ...tts, bold: true }),
        s.title && layText(ctx, f(s.title), sw, tts),
        s.date && layText(ctx, f(s.date), sw, tts),
      ].filter((l): l is Laid => !!l);
      return { img, lines, height: ih + lw + 4 + lines.reduce((a, l) => a + l.height, 0) };
    }),
  );
  const align = b.align ?? (n > 1 ? "spaceBetween" : "right");
  const gap = n > 1 ? Math.min(20, (width - n * sw) / (n - 1)) : 0;
  const xs = items.map((_, i) =>
    align === "spaceBetween"
      ? n === 1
        ? width - sw
        : (i * (width - sw)) / (n - 1)
      : alignX(align, width, n * sw + (n - 1) * gap) + i * (sw + gap),
  );
  return {
    height: Math.max(...items.map((it) => it.height)),
    draw(x, y) {
      const { doc } = ctx;
      for (const [i, it] of items.entries()) {
        const sx = x + xs[i]!;
        if (it.img) doc.image(it.img as never, sx, y, { fit: [sw, ih], align: "center", valign: "bottom" });
        doc
          .save()
          .lineWidth(lw)
          .moveTo(sx, y + ih + lw / 2)
          .lineTo(sx + sw, y + ih + lw / 2)
          .stroke(b.lineColor ?? "black")
          .restore();
        let ty = y + ih + lw + 4;
        for (const l of it.lines) {
          l.draw(sx, ty);
          ty += l.height;
        }
      }
    },
  };
}

/** Whether a header, footer, watermark or page number appears on page `n` of `total`. */
export function onPage(rule: PageRule, n: number, total: number): boolean {
  const to = rule.toPage === undefined ? total : rule.toPage < 0 ? total + 1 + rule.toPage : rule.toPage;
  if (n < (rule.fromPage ?? 1) || n > to) return false;
  const on = rule.showOn ?? "all";
  if (Array.isArray(on)) return on.includes(n);
  return {
    all: true,
    first: n === 1,
    last: n === total,
    notFirst: n > 1,
    notLast: n < total,
    odd: n % 2 === 1,
    even: n % 2 === 0,
  }[on];
}

interface LaidRow {
  height: number;
  cells: { x: number; w: number; laid: Laid; style: CellStyle }[];
}

async function layTable(
  ctx: Ctx,
  b: BlockOf<"table">,
  scope: Scope,
  ts: TextStyle,
  width: number,
): Promise<Laid> {
  const { widths } = resolveWidths(b.widths, width, 0);
  const lay0 = b.layout ?? {};
  // Expand repeating rows.
  const rows: [(string | Cell)[], Scope][] = [];
  for (const r of b.body) {
    if (Array.isArray(r)) rows.push([r, scope]);
    else if (!test(r.showIf, scope)) continue;
    else if (!r.isIterable) rows.push([r.content, scope]);
    else {
      const items = lookup(scope, r.iterableKey) ?? [];
      if (!Array.isArray(items)) throw new Error(`table: "${r.iterableKey}" is not an array`);
      for (const [i, item] of items.entries())
        rows.push([r.content, [...scope, { $index: i, $number: i + 1 }, item]]);
    }
  }
  const head = b.headerRows ?? 0;
  const laidRows: LaidRow[] = [];
  for (const [ri, [cells, sc]] of rows.entries()) {
    const out: LaidRow = { height: 0, cells: [] };
    let col = 0;
    let x = 0;
    for (const raw of cells) {
      if (col >= widths.length) break;
      const cell = typeof raw === "string" ? { text: raw } : raw;
      const span = Math.min(cell.colSpan ?? 1, widths.length - col);
      const w = widths.slice(col, col + span).reduce((a, c) => a + c, 0);
      const zebra =
        lay0.zebraColor && ri >= head && (ri - head) % 2 === 1 ? { fillColor: lay0.zebraColor } : {};
      const style: CellStyle = { ...b.defaultCell, ...lay0.rowStyles?.[ri], ...zebra, ...defined(cell) };
      const p = pads(style, 4);
      const cts = { ...ts, ...pickText(style) };
      const inner = cell.blocks
        ? await layStack(ctx, cell.blocks, sc, cts, w - p.l - p.r)
        : layText(ctx, fill(cell.text ?? "", sc, ctx.fmt), w - p.l - p.r, cts);
      out.cells.push({ x, w, laid: inner, style });
      out.height = Math.max(out.height, inner.height + p.t + p.b);
      col += span;
      x += w;
    }
    laidRows.push(out);
  }

  const border = lay0.border ?? "all";
  const lw = lay0.lineWidth ?? 0.5;
  const line = (x1: number, y1: number, x2: number, y2: number, color: string) =>
    ctx.doc.save().lineWidth(lw).moveTo(x1, y1).lineTo(x2, y2).stroke(color).restore();
  const hc = lay0.hLineColor ?? "black";
  const vc = lay0.vLineColor ?? "black";

  const make = (body: LaidRow[], withHeader: boolean): Laid => {
    const all = withHeader ? [...laidRows.slice(0, head), ...body] : body;
    return {
      height: all.reduce((a, r) => a + r.height, 0),
      draw(x0, y0) {
        let y = y0;
        for (const r of all) {
          for (const c of r.cells) {
            const p = pads(c.style, 4);
            paintBox(ctx.doc, x0 + c.x, y, c.w, r.height, {
              fillColor: c.style.fillColor ?? c.style.backgroundColor,
            });
            c.laid.draw(x0 + c.x + p.l, y + p.t);
            if (border === "all") {
              line(x0 + c.x, y, x0 + c.x + c.w, y, hc);
              line(x0 + c.x, y + r.height, x0 + c.x + c.w, y + r.height, hc);
              line(x0 + c.x, y, x0 + c.x, y + r.height, vc);
              line(x0 + c.x + c.w, y, x0 + c.x + c.w, y + r.height, vc);
            }
          }
          if (border === "horizontal") {
            line(x0, y, x0 + width, y, hc);
            line(x0, y + r.height, x0 + width, y + r.height, hc);
          }
          y += r.height;
        }
        if (border === "outer") {
          line(x0, y0, x0 + width, y0, hc);
          line(x0, y, x0 + width, y, hc);
          line(x0, y0, x0, y, vc);
          line(x0 + width, y0, x0 + width, y, vc);
        }
      },
      split(avail, atTop) {
        let used = all.slice(0, withHeader ? head : 0).reduce((a, r) => a + r.height, 0);
        let k = 0;
        while (k < body.length && used + body[k]!.height <= avail) used += body[k++]!.height;
        if (k === 0 && atTop) k = 1; // a row taller than a page overflows alone; the rows after it still flow
        if (k === 0) return [null, this];
        return [make(body.slice(0, k), withHeader), make(body.slice(k), b.repeatHeader !== false)];
      },
    };
  };
  return make(laidRows.slice(head), true);
}

// ───────────── pages ─────────────

async function flow(
  ctx: Ctx,
  blocks: Block[],
  scope: Scope,
  ts: TextStyle,
  page: { left: number; top: number; bottom: number; width: number; pinBottom: boolean },
  newPage: () => void,
) {
  let y = page.top;
  let pendingBreak = false;
  const ends: number[] = [];
  const breakPage = () => {
    ends.push(y);
    newPage();
    y = page.top;
    pendingBreak = false;
  };
  for (const [b, sc] of expand(blocks, scope)) {
    if (b.type === "pageBreak") {
      breakPage();
      continue;
    }
    if (pendingBreak || (b.pageBreak === "before" && y > page.top)) breakPage();
    const ml = b.marginLeft ?? 0;
    let laid: Laid | null = await lay(ctx, b, sc, ts, page.width - ml - (b.marginRight ?? 0));
    if (b.absolutePosition) {
      laid.draw(b.absolutePosition.x, b.absolutePosition.y);
      continue;
    }
    y += b.marginTop ?? 0;
    if (b.type === "signature" && (b.position ?? "bottom") === "bottom" && page.pinBottom) {
      // Pinned to the bottom of the content area (just above the footer), on a new page if it does not fit.
      const mb = b.marginBottom ?? 0;
      if (laid.height + mb > page.bottom - y + 0.01 && y > page.top) breakPage();
      laid.draw(page.left + ml, page.bottom - mb - laid.height);
      y = page.bottom;
      pendingBreak = b.pageBreak === "after";
      continue;
    }
    while (laid) {
      const avail = page.bottom - y;
      if (laid.height <= avail + 0.01) {
        laid.draw(page.left + ml, y);
        y += laid.height;
        break;
      }
      const [first, rest]: [Laid | null, Laid | null] = laid.split?.(avail, y <= page.top) ?? [null, laid];
      if (first) first.draw(page.left + ml, y);
      else if (y <= page.top) {
        // Too tall for any page and cannot split: draw it anyway and let it overflow.
        laid.draw(page.left + ml, y);
        y += laid.height;
        break;
      }
      breakPage();
      laid = rest;
    }
    y += b.marginBottom ?? 0;
    pendingBreak = b.pageBreak === "after";
  }
  ends.push(y);
  return ends;
}

/** Render a document definition with data to PDF bytes. */
export async function render(
  def: CustomDocDefinition,
  data: unknown,
  allowFiles: boolean,
  warn: (message: string) => void,
): Promise<Buffer> {
  const ps = def.pageSize ?? "A4";
  let [W, H]: [number, number | "auto"] =
    typeof ps === "string" ? [...PAGE_SIZES[ps]] : [ps.width, ps.height];
  if (def.pageOrientation === "landscape" && H !== "auto") [W, H] = [Math.max(W, H), Math.min(W, H)];
  const autoHeight = H === "auto";
  const pageH = autoHeight ? MAX_PAGE_HEIGHT : (H as number);
  const m = def.margins ?? { top: 40, right: 40, bottom: 40, left: 40 };

  const doc = new PDFDocument({
    autoFirstPage: false,
    bufferPages: true,
    info: def.info as PDFKit.DocumentInfo,
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res, rej) => {
    doc.on("end", () => res(Buffer.concat(chunks)));
    doc.on("error", rej);
  });

  const warned = new Set<string>();
  const ctx: Ctx = {
    doc,
    fmt: { locale: def.locale ?? "en-US", timezone: def.timezone ?? "UTC" },
    styles: def.styles ?? {},
    fontKeys: {},
    images: new Map(),
    blocks: 0,
    allowFiles,
    fallbacks: def.fallbackFonts ?? [],
    glyphs: new Map(),
    // Once per message: a broken header logo would otherwise warn on every page.
    warn: (msg) => {
      if (!warned.has(msg)) warn(msg);
      warned.add(msg);
    },
  };
  doc.registerFont(FALLBACK[0], FALLBACK_NORMAL);
  doc.registerFont(FALLBACK[1], FALLBACK_BOLD);
  for (const [name, v] of Object.entries(def.fonts ?? {})) {
    const reg = async (variant: string, src: typeof v.normal | undefined) => {
      if (!src) return undefined;
      const key = `${name}:${variant}`;
      doc.registerFont(key, await loadBytes(src, ctx.allowFiles));
      return key;
    };
    const normal = (await reg("normal", v.normal))!;
    const bold = (await reg("bold", v.bold)) ?? normal;
    const italic = (await reg("italic", v.italic)) ?? normal;
    ctx.fontKeys[name] = [normal, bold, italic, (await reg("boldItalic", v.boldItalic)) ?? bold];
  }

  const ts: TextStyle = { font: "Helvetica", fontSize: 10, color: "black", ...def.defaultStyle };
  const scope: Scope = [data];
  const newPage = () => {
    if (doc.bufferedPageRange().count >= MAX_PAGES) throw new Error(`More than ${MAX_PAGES} pages`);
    doc.addPage({ size: [W, pageH], margin: 0 });
  };
  newPage();
  const ends = await flow(
    ctx,
    def.content,
    scope,
    ts,
    {
      left: m.left,
      top: m.top,
      bottom: pageH - m.bottom,
      width: W - m.left - m.right,
      pinBottom: !autoHeight,
    },
    newPage,
  );

  // Header, footer and watermark go on last, once the page count is known.
  const pages = doc.bufferedPageRange().count;
  const band = async (b: Band, sc: Scope) => {
    const l = b.marginLeft ?? m.left;
    return { laid: await layStack(ctx, b.blocks, sc, ts, W - l - (b.marginRight ?? m.right)), l };
  };
  let wmImage: PDFImage | undefined;
  const wmSrc = def.watermark?.image && fill(def.watermark.image.src, scope, ctx.fmt);
  if (wmSrc)
    try {
      wmImage = await image(ctx, wmSrc);
    } catch (e) {
      ctx.warn(`watermark: ${(e as Error).message}; skipping the image`);
    }
  const pg = def.pagination;
  const first = pg?.numberFrom ?? 1;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    const n = i + 1;
    const sc: Scope = [data, { $page: n - first + 1, $pages: pages - first + 1 }];
    const h = autoHeight ? Math.min(pageH, ends[i]! + m.bottom) : pageH;
    if (pg && onPage({ ...pg, fromPage: pg.fromPage ?? first }, n, pages)) {
      const pos = pg.position ?? "bottom-center";
      const margin = pg.margin ?? 20;
      const t = layText(ctx, fill(pg.text ?? "Page {{$page}} of {{$pages}}", sc, ctx.fmt), W - 2 * margin, {
        ...ts,
        fontSize: 9,
        ...pickText(pg),
        align: pos.endsWith("left") ? "left" : pos.endsWith("right") ? "right" : "center",
      });
      t.draw(margin, pos.startsWith("top") ? margin : h - margin - t.height);
    }
    if (def.header && onPage(def.header, n, pages)) {
      const { laid, l } = await band(def.header, sc);
      laid.draw(l, def.header.marginTop ?? 20);
    }
    if (def.footer && onPage(def.footer, n, pages)) {
      const { laid, l } = await band(def.footer, sc);
      laid.draw(l, h - (def.footer.marginBottom ?? 20) - laid.height);
    }
    if (def.watermark && onPage(def.watermark, n, pages)) {
      const wm = def.watermark;
      if (wmImage) {
        const { w, h: ih } = size(
          wmImage,
          wm.image!.width ?? (wm.image!.height ? undefined : W / 2),
          wm.image!.height,
          W,
        );
        doc
          .save()
          .opacity(wm.image!.opacity ?? wm.opacity ?? 0.15)
          .rotate(wm.image!.angle ?? 0, { origin: [W / 2, h / 2] })
          .image(wmImage as never, (W - w) / 2, (h - ih) / 2, { width: w, height: ih })
          .restore();
      }
      if (wm.text) {
        const t = layText(ctx, fill(wm.text, sc, ctx.fmt), W * 2, {
          ...ts,
          fontSize: wm.fontSize ?? 60,
          color: wm.color ?? "#999999",
          opacity: wm.opacity ?? 0.15,
          bold: true,
          align: "center",
        });
        doc.save().rotate(wm.angle ?? -45, { origin: [W / 2, h / 2] });
        t.draw(-W / 2, h / 2 - t.height / 2);
        doc.restore();
      }
    }
    // Crop "auto" pages to their content: PDFKit draws top-down from y = pageH.
    if (autoHeight)
      (doc.page as unknown as { dictionary: { data: { MediaBox: number[] } } }).dictionary.data.MediaBox = [
        0,
        pageH - h,
        W,
        pageH,
      ];
  }
  doc.end();
  return done;
}
