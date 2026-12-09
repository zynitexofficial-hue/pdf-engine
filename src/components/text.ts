import { z } from "zod";
import { ellipsize, wrapText, type Line } from "../layout/text.js";
import type { Painter } from "../layout/painter.js";
import type { ComponentDefinition, CompiledNode, Content, LayoutContext } from "./types.js";

/** Only these link schemes reach the PDF; javascript:, file: and others are rejected. */
const SAFE_HREF = /^(https?:|mailto:|tel:)/i;
const HREF_MSG = "href must be an http(s), mailto or tel URL";

const textProps = z
  .object({
    value: z
      .union([z.string(), z.number(), z.boolean(), z.null()])
      .transform((v) => (v === null ? "" : String(v))),
    maxLines: z.number().int().positive().optional(),
    ellipsis: z.boolean().default(true),
    href: z.string().regex(SAFE_HREF, HREF_MSG).optional(),
  })
  .strict();
type TextProps = z.infer<typeof textProps>;

function faceOf(node: CompiledNode, ctx: LayoutContext) {
  const s = node.style;
  return ctx.fonts.face(s.fontFamily, s.fontWeight, s.italic, `${node.sourcePath}.style`);
}

export function textContent(node: CompiledNode<TextProps>, ctx: LayoutContext, width: number): Content {
  const s = node.style;
  const face = faceOf(node, ctx);
  const missing = ctx.fonts.missingGlyphs(node.props.value, face);
  if (missing.length)
    ctx.diagnostics.warn(
      "MISSING_GLYPH",
      `Font "${s.fontFamily}" has no glyph for ${missing.map((c) => `"${c}" (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`).join(", ")}; register a font that covers it`,
      `${node.sourcePath}.props.value`,
      node.id,
    );
  let lines = wrapText(node.props.value, width, ctx.fonts, face, s.fontSize, s.letterSpacing, s.textIndent);
  const max = node.props.maxLines;
  if (max !== undefined && lines.length > max) {
    lines = lines.slice(0, max);
    if (node.props.ellipsis)
      lines[max - 1] = ellipsize(lines[max - 1]!, width, ctx.fonts, face, s.fontSize, s.letterSpacing);
  }
  const lh = s.fontSize * s.lineHeight;
  const ascent = (face.ascender / 1000) * s.fontSize;
  const halfLeading = (lh - ((face.ascender - face.descender) / 1000) * s.fontSize) / 2;
  const minBefore = node.pagination.minLinesBeforeBreak ?? 2;
  const minAfter = node.pagination.minLinesAfterBreak ?? 2;

  const make = (ls: Line[]): Content => ({
    height: ls.length * lh,
    paint(p: Painter, x: number, y: number) {
      ls.forEach((line, i) => {
        if (line.text === "") return;
        const room = width - line.indent;
        let lx = x + line.indent;
        let wordSpacing = s.wordSpacing;
        if (s.textAlign === "center") lx += (room - line.width) / 2;
        else if (s.textAlign === "right") lx += room - line.width;
        else if (s.textAlign === "justify" && !line.last) {
          const gaps = (line.text.match(/ /g) ?? []).length;
          if (gaps > 0) wordSpacing += (room - line.width) / gaps;
        }
        p.draw({
          kind: "text",
          x: lx,
          y: y + i * lh + halfLeading + ascent,
          text: line.text,
          font: face.key,
          size: s.fontSize,
          color: s.color,
          opacity: s.opacity,
          width: line.width,
          letterSpacing: s.letterSpacing,
          wordSpacing,
          underline: s.underline,
          strike: s.strike,
          link: node.props.href,
        });
      });
    },
    split(avail) {
      let n = Math.floor((avail + 0.001) / lh);
      if (n >= ls.length) return null;
      if (ls.length - n < minAfter) n = ls.length - minAfter;
      if (n < Math.min(minBefore, ls.length) || n <= 0) return null;
      return [make(ls.slice(0, n)), make(ls.slice(n))];
    },
  });
  return make(lines);
}

function intrinsic(node: CompiledNode<TextProps>, ctx: LayoutContext): number {
  const s = node.style;
  const face = faceOf(node, ctx);
  return (
    Math.max(
      ...node.props.value.split("\n").map((l) => ctx.fonts.width(l, face, s.fontSize, s.letterSpacing)),
    ) + s.textIndent
  );
}

export const text: ComponentDefinition<TextProps> = {
  type: "text",
  props: textProps,
  layout: (node, ctx, box) => textContent(node, ctx, box.width),
  intrinsicWidth: intrinsic,
};

export const paragraph: ComponentDefinition<TextProps> = {
  ...text,
  type: "paragraph",
  defaultLayout: { marginBottom: "6pt" },
};

export const link: ComponentDefinition<TextProps> = {
  ...text,
  type: "link",
  props: textProps.extend({
    href: z.string().regex(SAFE_HREF, HREF_MSG),
  }),
  defaultStyle: { color: "#2563EB", underline: true },
};

const headingProps = textProps.extend({ level: z.number().int().min(1).max(6).default(1) });
const HEADING_SIZES = [24, 20, 16, 14, 12, 10];
export const heading: ComponentDefinition<z.infer<typeof headingProps>> = {
  type: "heading",
  props: headingProps,
  defaultStyle: (p) => ({ fontSize: HEADING_SIZES[p.level - 1]!, fontWeight: 700 }),
  defaultLayout: { marginBottom: "6pt" },
  defaultPagination: { keepWithNext: true },
  layout: (node, ctx, box) => textContent(node, ctx, box.width),
  intrinsicWidth: intrinsic,
};
