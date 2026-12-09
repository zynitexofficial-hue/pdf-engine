import bwipjs from "bwip-js";
import QRCode from "qrcode";
import { z } from "zod";
import { ZynPDFError } from "../errors/index.js";
import { toPt } from "../units/index.js";
import type { ComponentDefinition, CompiledNode, LayoutContext } from "./types.js";

const length = z.union([z.number(), z.string()]);
const PT_PER_MM = 72 / 25.4;

const invalid = (node: CompiledNode, prop: string, msg: string) =>
  new ZynPDFError("INVALID_COMPONENT_PROPERTY", msg, {
    path: `${node.sourcePath}.props.${prop}`,
    componentId: node.id,
  });

/** Drawn width: the box width when the template sets a width, else the natural width capped by the box. */
const drawnWidth = (node: CompiledNode, boxWidth: number, natural: number) =>
  node.layout.width !== undefined || node.layout.flex !== undefined ? boxWidth : Math.min(boxWidth, natural);

// ---------------- image ----------------

const imageProps = z
  .object({
    src: z.string().min(1),
    fit: z.enum(["contain", "cover", "stretch"]).default("contain"),
    align: z.enum(["left", "center", "right"]).default("center"),
    valign: z.enum(["top", "center", "bottom"]).default("center"),
  })
  .strict();
type ImageProps = z.infer<typeof imageProps>;

const rasterOf = (node: CompiledNode<{ src: string }>, ctx: LayoutContext) => {
  const a = ctx.assets.resolve(node.props.src, `${node.sourcePath}.props.src`);
  if (a.kind === "svg") throw invalid(node, "src", 'This asset is an SVG; use the "svg" component');
  return a;
};

/** PNG/JPEG. Without a height the box keeps the image's aspect ratio. */
export const image: ComponentDefinition<ImageProps> = {
  type: "image",
  props: imageProps,
  shrinkToFit: true,
  intrinsicWidth: (node, ctx) => rasterOf(node, ctx).width,
  layout(node, ctx, box) {
    const a = rasterOf(node, ctx);
    const h = box.height ?? (box.width * a.height) / a.width;
    return {
      height: h,
      paint: (p, x, y) =>
        p.draw({
          kind: "image",
          x,
          y,
          w: box.width,
          h,
          data: a.bytes,
          fit: node.props.fit,
          align: node.props.align,
          valign: node.props.valign,
          radius: node.style.borderRadius,
          opacity: node.style.opacity,
        }),
    };
  },
};

// ---------------- svg ----------------

const svgProps = z
  .object({
    src: z.string().min(1).optional(),
    content: z.string().min(1).optional(),
    preserveAspectRatio: z
      .string()
      .regex(/^(none|x(Min|Mid|Max)Y(Min|Mid|Max)( meet| slice)?)$/)
      .default("xMidYMid meet"),
  })
  .strict()
  .refine((p) => !!p.src !== !!p.content, 'Give exactly one of "src" or "content"');
type SvgProps = z.infer<typeof svgProps>;

const svgOf = (node: CompiledNode<SvgProps>, ctx: LayoutContext) => {
  const p = node.props;
  const src = p.src ?? `data:image/svg+xml,${encodeURIComponent(p.content!)}`;
  const a = ctx.assets.resolve(src, `${node.sourcePath}.props.${p.src ? "src" : "content"}`);
  if (a.kind !== "svg") throw invalid(node, "src", 'This asset is not an SVG; use the "image" component');
  return a as typeof a & { svg: string };
};

/** Sanitised SVG drawn as vectors via svg-to-pdfkit. */
export const svg: ComponentDefinition<SvgProps> = {
  type: "svg",
  props: svgProps,
  shrinkToFit: true,
  intrinsicWidth: (node, ctx) => svgOf(node, ctx).width,
  layout(node, ctx, box) {
    const a = svgOf(node, ctx);
    const h = box.height ?? (box.width * a.height) / a.width;
    return {
      height: h,
      paint: (p, x, y) =>
        p.draw({
          kind: "svg",
          x,
          y,
          w: box.width,
          h,
          svg: a.svg,
          preserveAspectRatio: node.props.preserveAspectRatio,
          opacity: node.style.opacity,
        }),
    };
  },
};

// ---------------- QR code ----------------

const qrProps = z
  .object({
    value: z
      .union([z.string(), z.number()])
      .transform(String)
      .pipe(z.string().min(1, "QR value must not be empty")),
    size: length.default("25mm"),
    errorCorrection: z.enum(["L", "M", "Q", "H"]).default("M"),
    quietZone: z.number().int().min(0).max(10).default(4),
    color: z.string().default("#000000"),
    background: z.string().default("#FFFFFF"),
  })
  .strict();
type QrProps = z.infer<typeof qrProps>;

/** Vector QR code: dark modules are merged into horizontal runs of one filled path. */
export const qrcode: ComponentDefinition<QrProps> = {
  type: "qrcode",
  props: qrProps,
  shrinkToFit: true,
  intrinsicWidth: (node, ctx) => toPt(node.props.size, ctx.unit, `${node.sourcePath}.props.size`),
  layout(node, ctx, box) {
    const { value, errorCorrection, quietZone: q, color, background } = node.props;
    let qr: ReturnType<typeof QRCode.create>;
    try {
      qr = QRCode.create(value, { errorCorrectionLevel: errorCorrection });
    } catch (e) {
      throw invalid(node, "value", `Cannot encode QR code: ${(e as Error).message}`);
    }
    const n = qr.modules.size;
    let d = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n;) {
        if (!qr.modules.get(r, c)) {
          c++;
          continue;
        }
        const start = c;
        while (c < n && qr.modules.get(r, c)) c++;
        d += `M${start + q} ${r + q}h${c - start}v1h${start - c}z`;
      }
    }
    const side = drawnWidth(node, box.width, toPt(node.props.size, ctx.unit));
    const unit = side / (n + 2 * q);
    return {
      height: side,
      paint(p, x, y) {
        if (background !== "transparent")
          p.draw({
            kind: "rect",
            x,
            y,
            w: side,
            h: side,
            radius: 0,
            fill: background,
            opacity: node.style.opacity,
          });
        p.draw({ kind: "path", d, x, y, scale: unit, fill: color, opacity: node.style.opacity });
      },
    };
  },
};

// ---------------- barcode ----------------

const FORMATS = {
  code128: "code128",
  code39: "code39",
  ean13: "ean13",
  ean8: "ean8",
  upca: "upca",
  upce: "upce",
  itf: "interleaved2of5",
  itf14: "itf14",
  datamatrix: "datamatrix",
  pdf417: "pdf417",
} as const;
const TWO_D = new Set(["datamatrix", "pdf417"]);

const barcodeProps = z
  .object({
    format: z.enum(Object.keys(FORMATS) as [keyof typeof FORMATS, ...(keyof typeof FORMATS)[]]),
    value: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1)),
    /** Bar height for 1D codes. */
    height: length.default("12mm"),
    /** Narrow bar (module) width. */
    moduleWidth: length.default("0.33mm"),
    showText: z.boolean().default(true),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "color must be #RRGGBB")
      .default("#000000"),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "background must be #RRGGBB")
      .optional(),
  })
  .strict();
type BarcodeProps = z.infer<typeof barcodeProps>;

function barcodeSvg(node: CompiledNode<BarcodeProps>, ctx: LayoutContext) {
  const p = node.props;
  const twoD = TWO_D.has(p.format);
  // bwip-js draws one viewBox unit per module at scale 1 (1D bar height is in 1/72in units); scaling
  // the whole drawing by k makes a module `moduleWidth` wide, so bar height is requested as height/k.
  const k = toPt(p.moduleWidth, ctx.unit, `${node.sourcePath}.props.moduleWidth`);
  let svgText: string;
  try {
    svgText = bwipjs.toSVG({
      bcid: FORMATS[p.format],
      text: p.value,
      scale: 1,
      ...(!twoD && { height: toPt(p.height, ctx.unit, `${node.sourcePath}.props.height`) / k / PT_PER_MM }),
      includetext: p.showText && !twoD,
      textxalign: "center",
      textyoffset: -2, // gap between bars and human-readable text (negative = down)
      barcolor: p.color.slice(1),
      ...(p.background && { backgroundcolor: p.background.slice(1) }),
    });
  } catch (e) {
    throw invalid(
      node,
      "value",
      `Invalid ${p.format} data "${p.value}": ${String((e as Error).message ?? e).replace(/^\w+: /, "")}`,
    );
  }
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svgText);
  if (!vb) throw invalid(node, "value", "Barcode generator returned no viewBox");
  return { svgText, width: Number(vb[1]) * k, height: Number(vb[2]) * k };
}

/** 1D/2D barcodes rendered as vectors from bwip-js SVG output. */
export const barcode: ComponentDefinition<BarcodeProps> = {
  type: "barcode",
  props: barcodeProps,
  shrinkToFit: true,
  intrinsicWidth: (node, ctx) => barcodeSvg(node, ctx).width,
  layout(node, ctx, box) {
    const b = barcodeSvg(node, ctx);
    const w = drawnWidth(node, box.width, b.width);
    const h = (w * b.height) / b.width;
    return {
      height: h,
      paint: (p, x, y) =>
        p.draw({
          kind: "svg",
          x,
          y,
          w,
          h,
          svg: b.svgText,
          preserveAspectRatio: "xMinYMin meet",
          opacity: node.style.opacity,
        }),
    };
  },
};
