import PDFDocument from "pdfkit";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ZynPDFError } from "../errors/index.js";

export type AssetSource = string | Uint8Array | ArrayBuffer;

export interface LoadedAsset {
  kind: "png" | "jpeg" | "svg";
  bytes: Buffer;
  /** Sanitised SVG markup (svg only). */
  svg?: string;
  /** Intrinsic size in points (raster: 1px = 1pt, like PDFKit). */
  width: number;
  height: number;
}

export interface AssetLimits {
  maxAssets: number;
  maxAssetBytes: number;
  maxImagePixels: number;
}

/** Decode a data: URL (base64 or percent-encoded). */
function fromDataUrl(src: string, path: string): Buffer {
  const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(src);
  if (!m) throw new ZynPDFError("ASSET_ERROR", "Malformed data: URL", { path });
  return m[2] ? Buffer.from(m[3]!, "base64") : Buffer.from(decodeURIComponent(m[3]!), "utf8");
}

/** Bytes from trusted code: Buffer/Uint8Array/ArrayBuffer, data: URL, inline SVG markup or file path. */
export function loadTrustedSource(src: AssetSource, name: string): Buffer {
  if (typeof src !== "string") return Buffer.from(src instanceof ArrayBuffer ? new Uint8Array(src) : src);
  if (src.startsWith("data:")) return fromDataUrl(src, `assets.${name}`);
  if (src.trimStart().startsWith("<")) return Buffer.from(src, "utf8");
  try {
    return readFileSync(src);
  } catch (e) {
    throw new ZynPDFError(
      "ASSET_ERROR",
      `Cannot read asset "${name}" from "${src}": ${(e as Error).message}`,
    );
  }
}

/**
 * Reject SVG features that could execute code or reach outside the document: scripts, event
 * handlers, foreignObject, DTD/entities, external hrefs/url() and @import. Only `#fragment` and
 * inline PNG/JPEG data URLs may be referenced.
 */
export function sanitizeSvg(svg: string, path: string): string {
  const fail = (why: string) => {
    throw new ZynPDFError("SECURITY_VIOLATION", `Unsafe SVG: ${why}`, { path });
  };
  if (!/<svg[\s>]/i.test(svg)) fail("no <svg> root element");
  if (/<!DOCTYPE|<!ENTITY/i.test(svg)) fail("DOCTYPE/ENTITY declarations are not allowed");
  if (/<\s*(script|foreignObject|iframe|object|embed)\b/i.test(svg))
    fail("script-capable elements are not allowed");
  if (/\son[a-z]+\s*=/i.test(svg)) fail("event handler attributes are not allowed");
  if (/@import/i.test(svg)) fail("@import is not allowed");
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) {
    const v = m[1]!.trim();
    if (!v.startsWith("#") && !/^data:image\/(png|jpeg);base64,/i.test(v))
      fail(`external reference "${v.slice(0, 60)}"`);
  }
  for (const m of svg.matchAll(/url\(\s*['"]?([^'")]*)/gi))
    if (!m[1]!.trim().startsWith("#")) fail(`external url(${m[1]!.slice(0, 60)})`);
  return svg;
}

const SVG_LEN = /^\s*(\d*\.?\d+)\s*(px|pt|mm|cm|in)?\s*$/;
const SVG_UNIT: Record<string, number> = { px: 0.75, pt: 1, mm: 72 / 25.4, cm: 72 / 2.54, in: 72 };

/** Intrinsic SVG size in points from width/height attributes, else viewBox. */
export function svgSize(svg: string, path: string): { width: number; height: number } {
  const root = /<svg\b([^>]*)>/i.exec(svg)?.[1] ?? "";
  const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  const len = (v: string | undefined) => {
    const m = v ? SVG_LEN.exec(v) : null;
    return m ? Number(m[1]) * SVG_UNIT[m[2] ?? "px"]! : undefined;
  };
  const vb = attr("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const vw = vb && vb.length === 4 ? vb[2] : undefined;
  const vh = vb && vb.length === 4 ? vb[3] : undefined;
  let w = len(attr("width"));
  let h = len(attr("height"));
  if (w === undefined && h === undefined && vw && vh) [w, h] = [vw * 0.75, vh * 0.75];
  else if (w !== undefined && h === undefined && vw && vh) h = (w * vh) / vw;
  else if (h !== undefined && w === undefined && vw && vh) w = (h * vw) / vh;
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h))
    throw new ZynPDFError("ASSET_ERROR", "SVG needs width/height or a viewBox to determine its size", {
      path,
    });
  return { width: w, height: h };
}

/**
 * Per-document asset resolver. Sources: `asset://name` (template `assets` map, then engine-registered
 * assets) or inline `data:` URLs. Remote URLs and file paths are refused for templates.
 */
export class AssetContext {
  private readonly cache = new Map<string, LoadedAsset>();
  /** Identical bytes from different sources share one decoded asset (and one embedded image). */
  private readonly byHash = new Map<string, LoadedAsset>();
  private probe?: InstanceType<typeof PDFDocument>;
  private total = 0;

  constructor(
    private readonly engineAssets: ReadonlyMap<string, Buffer>,
    private readonly templateAssets: Readonly<Record<string, { source: string }>>,
    private readonly limits: AssetLimits,
  ) {}

  resolve(src: string, path: string, seen: string[] = []): LoadedAsset {
    const hit = this.cache.get(src);
    if (hit) return hit;
    let bytes: Buffer;
    if (src.startsWith("asset://")) {
      const name = src.slice(8);
      if (seen.includes(name))
        throw new ZynPDFError(
          "CIRCULAR_REFERENCE",
          `Circular asset reference: ${[...seen, name].join(" → ")}`,
          { path },
        );
      if (Object.hasOwn(this.templateAssets, name)) {
        const a = this.resolve(this.templateAssets[name]!.source, `assets.${name}.source`, [...seen, name]);
        this.cache.set(src, a);
        return a;
      }
      const b = this.engineAssets.get(name);
      if (!b) throw new ZynPDFError("ASSET_ERROR", `Unknown asset "${name}"`, { path });
      bytes = b;
    } else if (src.startsWith("data:")) {
      bytes = fromDataUrl(src, path);
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(src)) {
      throw new ZynPDFError(
        "SECURITY_VIOLATION",
        `Remote assets are not supported yet ("${src.slice(0, 80)}"); register it with engine.registerAsset()`,
        { path },
      );
    } else {
      throw new ZynPDFError(
        "SECURITY_VIOLATION",
        `Templates cannot load files ("${src.slice(0, 80)}"); use asset://name or a data: URL`,
        { path },
      );
    }
    if (++this.total > this.limits.maxAssets)
      throw new ZynPDFError("RESOURCE_LIMIT_EXCEEDED", `More than ${this.limits.maxAssets} assets`, { path });
    if (bytes.length > this.limits.maxAssetBytes)
      throw new ZynPDFError(
        "RESOURCE_LIMIT_EXCEEDED",
        `Asset is ${bytes.length} bytes; maximum is ${this.limits.maxAssetBytes}`,
        { path },
      );
    const hash = createHash("sha256").update(bytes).digest("hex");
    const asset = this.byHash.get(hash) ?? this.decode(bytes, path);
    this.byHash.set(hash, asset);
    this.cache.set(src, asset);
    return asset;
  }

  private decode(bytes: Buffer, path: string): LoadedAsset {
    const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (isPng || isJpeg) {
      this.probe ??= new PDFDocument({ autoFirstPage: false });
      let img: { width: number; height: number };
      try {
        // openImage exists in PDFKit but is missing from @types/pdfkit.
        img = (
          this.probe as unknown as { openImage(b: Buffer): { width: number; height: number } }
        ).openImage(bytes);
      } catch (e) {
        throw new ZynPDFError(
          "ASSET_ERROR",
          `Invalid ${isPng ? "PNG" : "JPEG"} image: ${(e as Error).message}`,
          { path },
        );
      }
      if (img.width * img.height > this.limits.maxImagePixels)
        throw new ZynPDFError(
          "RESOURCE_LIMIT_EXCEEDED",
          `Image is ${img.width}×${img.height}px; maximum is ${this.limits.maxImagePixels} pixels`,
          { path },
        );
      return { kind: isPng ? "png" : "jpeg", bytes, width: img.width, height: img.height };
    }
    const text = bytes.toString("utf8");
    // Anything that looks like markup with an <svg> element is treated as SVG and must pass sanitising.
    if (/^\s*</.test(text) && /<svg[\s>/]/i.test(text)) {
      const svg = sanitizeSvg(text, path);
      return { kind: "svg", bytes, svg, ...svgSize(svg, path) };
    }
    throw new ZynPDFError("ASSET_ERROR", "Unsupported asset format; supported: PNG, JPEG, SVG", { path });
  }
}
