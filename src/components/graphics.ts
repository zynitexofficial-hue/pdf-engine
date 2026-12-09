import { z } from "zod";
import { ZynPDFError } from "../errors/index.js";
import { toPt } from "../units/index.js";
import type { ComponentDefinition, CompiledNode } from "./types.js";

const paint = {
  fill: z.string().optional(),
  stroke: z.string().optional(),
  strokeWidth: z.union([z.number(), z.string()]).default(1),
  dash: z.tuple([z.number().positive(), z.number().positive()]).optional(),
};
const length = z.union([z.number(), z.string()]);

type PaintProps = { fill?: string; stroke?: string; strokeWidth: number | string; dash?: [number, number] };

function paintOf(node: CompiledNode<PaintProps>) {
  const p = node.props;
  if (!p.fill && !p.stroke)
    throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", `${node.type} needs "fill" and/or "stroke"`, {
      path: `${node.sourcePath}.props`,
      componentId: node.id,
    });
  return {
    fill: p.fill,
    stroke: p.stroke,
    lineWidth: p.stroke ? toPt(p.strokeWidth, "pt") : 0,
    dash: p.dash,
    opacity: node.style.opacity,
  };
}

function requireHeight(node: CompiledNode, h: number | undefined): number {
  if (h !== undefined) return h;
  throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", `${node.type} needs layout.height`, {
    path: `${node.sourcePath}.layout.height`,
    componentId: node.id,
  });
}

export const rectangle: ComponentDefinition<PaintProps & { radius: number | string }> = {
  type: "rectangle",
  props: z.object({ ...paint, radius: length.default(0) }).strict(),
  layout(node, ctx, box) {
    const h = requireHeight(node, box.height);
    const r = toPt(node.props.radius, ctx.unit);
    const pt = paintOf(node);
    return {
      height: h,
      paint: (p, x, y) => p.draw({ kind: "rect", x, y, w: box.width, h, radius: r, ...pt }),
    };
  },
};

export const ellipse: ComponentDefinition<PaintProps> = {
  type: "ellipse",
  props: z.object(paint).strict(),
  layout(node, ctx, box) {
    const h = requireHeight(node, box.height);
    const pt = paintOf(node);
    return {
      height: h,
      paint: (p, x, y) =>
        p.draw({
          kind: "ellipse",
          cx: x + box.width / 2,
          cy: y + h / 2,
          rx: box.width / 2,
          ry: h / 2,
          ...pt,
        }),
    };
  },
};

export const circle: ComponentDefinition<PaintProps & { radius: number | string }> = {
  type: "circle",
  props: z.object({ ...paint, radius: length }).strict(),
  intrinsicWidth: (node, ctx) => 2 * toPt(node.props.radius, ctx.unit),
  layout(node, ctx) {
    const r = toPt(node.props.radius, ctx.unit, `${node.sourcePath}.props.radius`);
    const pt = paintOf(node);
    return {
      height: 2 * r,
      paint: (p, x, y) => p.draw({ kind: "ellipse", cx: x + r, cy: y + r, rx: r, ry: r, ...pt }),
    };
  },
};

const point = z.tuple([length, length]);

export const line: ComponentDefinition<{
  from?: [number | string, number | string];
  to?: [number | string, number | string];
  stroke: string;
  strokeWidth: number | string;
  dash?: [number, number];
}> = {
  type: "line",
  props: z
    .object({
      from: point.optional(),
      to: point.optional(),
      stroke: z.string().default("#000000"),
      strokeWidth: length.default(1),
      dash: paint.dash,
    })
    .strict(),
  layout(node, ctx, box) {
    const pt = (v: number | string) => toPt(v, ctx.unit, `${node.sourcePath}.props`);
    const lw = toPt(node.props.strokeWidth, "pt");
    const from = node.props.from ? node.props.from.map(pt) : [0, lw / 2];
    const to = node.props.to ? node.props.to.map(pt) : [box.width, lw / 2];
    const h = box.height ?? Math.max(from[1]!, to[1]!, lw);
    return {
      height: h,
      paint: (p, x, y) =>
        p.draw({
          kind: "line",
          x1: x + from[0]!,
          y1: y + from[1]!,
          x2: x + to[0]!,
          y2: y + to[1]!,
          stroke: node.props.stroke,
          lineWidth: lw,
          dash: node.props.dash,
          opacity: node.style.opacity,
        }),
    };
  },
};

export const polygon: ComponentDefinition<PaintProps & { points: [number | string, number | string][] }> = {
  type: "polygon",
  props: z.object({ ...paint, points: z.array(point).min(3) }).strict(),
  layout(node, ctx) {
    const pts = node.props.points.map(([a, b]) => [toPt(a, ctx.unit), toPt(b, ctx.unit)] as [number, number]);
    const h = Math.max(...pts.map((q) => q[1]));
    const pt = paintOf(node);
    return {
      height: h,
      paint: (p, x, y) => p.draw({ kind: "polygon", points: pts.map(([a, b]) => [x + a, y + b]), ...pt }),
    };
  },
};

/** SVG path data; `viewBoxHeight` (in path units) + `scale` set the size. */
export const path: ComponentDefinition<PaintProps & { d: string; scale: number; height: number | string }> = {
  type: "path",
  props: z
    .object({
      ...paint,
      d: z.string().regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/, "Invalid SVG path data"),
      scale: z.number().positive().default(1),
      height: length,
    })
    .strict(),
  layout(node, ctx) {
    const h = toPt(node.props.height, ctx.unit);
    const pt = paintOf(node);
    return {
      height: h,
      paint: (p, x, y) => p.draw({ kind: "path", d: node.props.d, x, y, scale: node.props.scale, ...pt }),
    };
  },
};
