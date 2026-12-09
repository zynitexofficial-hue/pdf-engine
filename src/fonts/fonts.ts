import PDFDocument from "pdfkit";
import { readFileSync } from "node:fs";
import { Diagnostics, ZynPDFError } from "../errors/index.js";

export type FontSource = string | Uint8Array | ArrayBuffer;
export interface FontFamily {
  normal: FontSource;
  bold?: FontSource;
  italic?: FontSource;
  boldItalic?: FontSource;
}
type Variant = keyof FontFamily;

const STANDARD: Record<string, Record<Variant, string>> = {
  Helvetica: {
    normal: "Helvetica",
    bold: "Helvetica-Bold",
    italic: "Helvetica-Oblique",
    boldItalic: "Helvetica-BoldOblique",
  },
  Times: {
    normal: "Times-Roman",
    bold: "Times-Bold",
    italic: "Times-Italic",
    boldItalic: "Times-BoldItalic",
  },
  Courier: {
    normal: "Courier",
    bold: "Courier-Bold",
    italic: "Courier-Oblique",
    boldItalic: "Courier-BoldOblique",
  },
};
STANDARD["Times-Roman"] = STANDARD.Times!;

export const STANDARD_FAMILIES = Object.keys(STANDARD);

/** Turn a source into bytes. Strings are data: URLs or (trusted code only) file paths. */
export function loadFontSource(src: FontSource, allowFiles: boolean, path?: string): Buffer {
  if (typeof src !== "string") return Buffer.from(src instanceof ArrayBuffer ? new Uint8Array(src) : src);
  const m = /^data:[^;,]*;base64,(.*)$/s.exec(src);
  if (m) return Buffer.from(m[1]!, "base64");
  if (!allowFiles)
    throw new ZynPDFError(
      "SECURITY_VIOLATION",
      "Template fonts must be base64 data: URLs; register file fonts with engine.registerFont()",
      { path },
    );
  try {
    return readFileSync(src);
  } catch (e) {
    throw new ZynPDFError("FONT_ERROR", `Cannot read font "${src}": ${(e as Error).message}`, { path });
  }
}

export interface FontFace {
  key: string;
  ascender: number; // per 1000 em
  descender: number; // negative, per 1000 em
}

type PDFDoc = InstanceType<typeof PDFDocument>;
type PDFFontInternal = {
  ascender: number;
  descender: number;
  widthOfString(s: string, size: number): number;
  font: { characterToGlyph?(cp: number): string; hasGlyphForCodePoint?(cp: number): boolean };
};

/**
 * Parsed fonts, shared between documents so registered fonts are parsed once per engine, not per
 * generate() call. Keyed by the bytes object, so per-document template fonts are freed with the document.
 */
const PARSED = new WeakMap<Buffer, unknown>();

/**
 * Per-document font context: resolves family/weight/style to a font key, measures text with real
 * font metrics, and registers the same fonts on the output document.
 */
export class FontContext {
  private readonly measurer: PDFDoc;
  private readonly faces = new Map<string, FontFace>();
  private readonly warned = new Set<string>();
  /** key → bytes for custom fonts (registered on the output doc). */
  readonly custom = new Map<string, Buffer>();

  constructor(
    private readonly families: ReadonlyMap<string, Partial<Record<Variant, Buffer>>>,
    private readonly diagnostics: Diagnostics,
  ) {
    this.measurer = new PDFDocument({ autoFirstPage: false });
    for (const [name, variants] of families) {
      for (const [v, bytes] of Object.entries(variants)) {
        if (!bytes) continue;
        const key = `${name}#${v}`;
        try {
          this.measurer.registerFont(key, bytes);
          const internal = this.measurer as unknown as {
            _fontFamilies: Record<string, unknown>;
            _font: unknown;
          };
          const parsed = PARSED.get(bytes);
          if (parsed) internal._fontFamilies[key] = parsed;
          else {
            this.measurer.font(key);
            PARSED.set(bytes, internal._font);
          }
        } catch (e) {
          throw new ZynPDFError(
            "FONT_ERROR",
            `Invalid font data for "${name}" (${v}): ${(e as Error).message}`,
          );
        }
        this.custom.set(key, bytes);
      }
    }
  }

  face(family: string, weight: number, italic: boolean, path?: string): FontFace {
    const want: Variant = weight >= 600 ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "normal";
    const cacheKey = `${family}|${want}`;
    const hit = this.faces.get(cacheKey);
    if (hit) return hit;
    let key: string;
    const std = STANDARD[family];
    if (std) key = std[want];
    else {
      const fam = this.families.get(family);
      if (!fam)
        throw new ZynPDFError(
          "FONT_ERROR",
          `Unknown font family "${family}". Standard families: ${STANDARD_FAMILIES.join(", ")}`,
          { path },
        );
      const order: Variant[] = [want, want === "boldItalic" ? "bold" : "normal", "normal"];
      const got = order.find((v) => fam[v]) ?? "normal";
      if (got !== want && !this.warned.has(cacheKey)) {
        this.warned.add(cacheKey);
        this.diagnostics.warn("FONT_ERROR", `Font "${family}" has no ${want} variant; using ${got}`, path);
      }
      key = `${family}#${got}`;
    }
    this.measurer.font(key);
    const f = (this.measurer as unknown as { _font: PDFFontInternal })._font;
    const face = { key, ascender: f.ascender, descender: f.descender };
    this.faces.set(cacheKey, face);
    return face;
  }

  /** Characters in `text` the font cannot draw (standard fonts only cover WinAnsi). */
  missingGlyphs(text: string, face: FontFace): string[] {
    this.measurer.font(face.key);
    const f = (this.measurer as unknown as { _font: PDFFontInternal })._font.font;
    const missing = new Set<string>();
    for (const ch of text) {
      if (/\s/.test(ch)) continue;
      const cp = ch.codePointAt(0)!;
      const ok = f.hasGlyphForCodePoint ? f.hasGlyphForCodePoint(cp) : f.characterToGlyph?.(cp) !== ".notdef";
      if (!ok) missing.add(ch);
    }
    return [...missing];
  }

  width(text: string, face: FontFace, size: number, letterSpacing = 0): number {
    this.measurer.font(face.key);
    const f = (this.measurer as unknown as { _font: PDFFontInternal })._font;
    return f.widthOfString(text, size) + letterSpacing * Math.max(0, text.length - 1);
  }
}
