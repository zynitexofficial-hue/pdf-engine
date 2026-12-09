import { z } from "zod";
import { ZynPDFError } from "../errors/index.js";
import { absolutize, EPS } from "../layout/box.js";
import { parseDimension, resolveDimension, toPt } from "../units/index.js";
import type { Block, ComponentDefinition, CompiledNode, Content, LayoutContext } from "./types.js";

const empty = z.object({}).strict().default({});

function gapOf(node: CompiledNode, ctx: LayoutContext): number {
  return node.layout.gap !== undefined ? toPt(node.layout.gap, ctx.unit, `${node.sourcePath}.layout.gap`) : 0;
}

/** Vertical flow of children; splits between (or inside) children across pages. */
export function stackContent(node: CompiledNode, ctx: LayoutContext, width: number): Content {
  const gap = gapOf(node, ctx);
  const flow: Block[] = [];
  const abs: Block[] = [];
  for (const child of node.children) {
    if (child.layout.position === "absolute") abs.push(absolutize(ctx.layoutChild(child, width), ctx));
    else flow.push(ctx.layoutChild(child, width));
  }
  const align = node.layout.alignItems ?? "stretch";

  const make = (blocks: Block[], absolutes: Block[]): Content => {
    const offsets: number[] = [];
    let y = 0;
    blocks.forEach((b, i) => {
      if (i > 0) y += gap;
      y += b.margin.top;
      offsets.push(y);
      y += b.height + b.margin.bottom;
    });
    const isBreak = (i: number) =>
      i > 0 &&
      i < blocks.length &&
      (blocks[i]!.node.pagination.breakBefore || blocks[i - 1]!.node.pagination.breakAfter);
    const forcedBreak = blocks.some((b, i) => b.forcedBreak || isBreak(i));
    return {
      height: y,
      forcedBreak,
      paint(p, x, top) {
        blocks.forEach((b, i) => {
          const a = b.node.layout.alignSelf ?? align;
          const room = width - b.margin.left - b.margin.right;
          const dx = a === "center" ? (room - b.width) / 2 : a === "end" ? room - b.width : 0;
          b.paint(p, x + b.margin.left + dx, top + offsets[i]!);
        });
        for (const b of absolutes) b.paint(p, 0, 0);
      },
      split(avail) {
        const cut = (k: number): [Content, Content] | null => {
          while (k > 0 && blocks[k - 1]!.node.pagination.keepWithNext && !isBreak(k)) k--;
          if (k <= 0) return null;
          return [make(blocks.slice(0, k), absolutes), make(blocks.slice(k), [])];
        };
        for (let i = 0; i < blocks.length; i++) {
          if (isBreak(i)) return cut(i);
          const b = blocks[i]!;
          const top = offsets[i]!;
          if (top + b.height <= avail + EPS && !b.forcedBreak) continue;
          const parts = b.split?.(avail - top);
          if (parts)
            return [
              make([...blocks.slice(0, i), parts[0]], absolutes),
              make([parts[1], ...blocks.slice(i + 1)], []),
            ];
          if (top + b.height <= avail + EPS) continue; // forced break inside could not be honoured here
          return cut(i);
        }
        return null;
      },
    };
  };
  return make(flow, abs);
}

const stackDef = (type: string): ComponentDefinition => ({
  type,
  props: empty,
  acceptsChildren: true,
  layout: (node, ctx, box) => stackContent(node, ctx, box.width),
  intrinsicWidth: (node, ctx) => Math.max(0, ...node.children.map((c) => childIntrinsic(c, ctx))),
});

export const stack = stackDef("stack");
export const column = stackDef("column");
export const box = stackDef("box");
export const container = stackDef("container");

function childIntrinsic(node: CompiledNode, ctx: LayoutContext): number {
  const w = parseDimension(node.layout.width, ctx.unit);
  if (w.kind === "pt") return w.value;
  const def = ctx.registry.get(node.type);
  const s = node.style.border;
  const pad = ctx.edges(node, "padding");
  const mar = ctx.edges(node, "margin");
  return (
    (def?.intrinsicWidth?.(node, ctx) ?? 0) +
    pad.left +
    pad.right +
    s.left.width +
    s.right.width +
    mar.left +
    mar.right
  );
}

/** Horizontal layout. Rows never split across pages. */
export const row: ComponentDefinition = {
  type: "row",
  props: empty,
  acceptsChildren: true,
  defaultPagination: { keepTogether: true },
  intrinsicWidth: (node, ctx) =>
    node.children.reduce((s, c) => s + childIntrinsic(c, ctx), 0) +
    gapOf(node, ctx) * Math.max(0, node.children.length - 1),
  layout(node, ctx, box) {
    const gap = gapOf(node, ctx);
    const flowNodes = node.children.filter((c) => c.layout.position !== "absolute");
    const absolutes = node.children
      .filter((c) => c.layout.position === "absolute")
      .map((c) => absolutize(ctx.layoutChild(c, box.width), ctx));
    const room = box.width - gap * Math.max(0, flowNodes.length - 1);
    // Width allocation: fixed/percent first, then auto at max-content, then flex shares the rest.
    const slots: (number | undefined)[] = [];
    const flex: number[] = [];
    let used = 0;
    const autos: number[] = [];
    flowNodes.forEach((c, i) => {
      const d = parseDimension(c.layout.width, ctx.unit, `${c.sourcePath}.layout.width`);
      const mar = ctx.edges(c, "margin");
      if (c.layout.flex !== undefined || d.kind === "flex") {
        flex[i] = c.layout.flex ?? (d.kind === "flex" ? d.value : 1);
        return;
      }
      const fixed = resolveDimension(d, room);
      if (fixed !== undefined) {
        slots[i] = fixed + mar.left + mar.right;
        used += slots[i]!;
      } else autos.push(i);
    });
    let autoTotal = 0;
    const want = new Map<number, number>();
    for (const i of autos) {
      const w = childIntrinsic(flowNodes[i]!, ctx);
      want.set(i, w);
      autoTotal += w;
    }
    const left = Math.max(0, room - used);
    const scale = autoTotal > left && autoTotal > 0 ? left / autoTotal : 1;
    for (const i of autos) {
      slots[i] = want.get(i)! * scale;
      used += slots[i]!;
    }
    const flexTotal = flex.reduce((s, f) => s + (f ?? 0), 0);
    const rest = Math.max(0, room - used);
    flex.forEach((f, i) => {
      if (f !== undefined) slots[i] = flexTotal > 0 ? (rest * f) / flexTotal : 0;
    });
    if (used > room + EPS)
      ctx.diagnostics.warn(
        "LAYOUT_ERROR",
        `Row children need ${used.toFixed(1)}pt but only ${room.toFixed(1)}pt is available`,
        node.sourcePath,
        node.id,
      );

    const align = node.layout.alignItems ?? "start";
    let blocks = flowNodes.map((c, i) => ctx.layoutChild(c, slots[i]!, { width: slots[i]! }));
    const outer = (b: Block) => b.height + b.margin.top + b.margin.bottom;
    const contentH = Math.max(0, ...blocks.map(outer));
    const height = box.height ?? contentH;
    blocks = blocks.map((b, i) => {
      const a = b.node.layout.alignSelf ?? align;
      if (a !== "stretch" || b.node.layout.height !== undefined) return b;
      return ctx.layoutChild(flowNodes[i]!, slots[i]!, {
        width: slots[i]!,
        height: height - b.margin.top - b.margin.bottom,
      });
    });

    const free = Math.max(0, room - slots.reduce<number>((s, w) => s + (w ?? 0), 0));
    const n = blocks.length;
    const j = node.layout.justifyContent ?? "start";
    let start = 0;
    let between = gap;
    if (j === "center") start = free / 2;
    else if (j === "end") start = free;
    else if (j === "space-between" && n > 1) between += free / (n - 1);
    else if (j === "space-around" && n > 0) {
      start = free / n / 2;
      between += free / n;
    } else if (j === "space-evenly") {
      start = free / (n + 1);
      between += free / (n + 1);
    }
    return {
      height,
      paint(p, x, y) {
        let cx = x + start;
        blocks.forEach((b, i) => {
          const a = b.node.layout.alignSelf ?? align;
          const room = height - outer(b);
          const dy = a === "center" ? room / 2 : a === "end" ? room : 0;
          b.paint(p, cx + b.margin.left, y + b.margin.top + dy);
          cx += slots[i]! + between;
        });
        for (const b of absolutes) b.paint(p, 0, 0);
      },
    };
  },
};

export const spacer: ComponentDefinition<{ size: number | string }> = {
  type: "spacer",
  props: z.object({ size: z.union([z.number(), z.string()]).default(0) }).strict(),
  layout: (node, ctx, box) => ({
    height: box.height ?? toPt(node.props.size, ctx.unit, `${node.sourcePath}.props.size`),
    paint() {},
  }),
};

export const pageBreak: ComponentDefinition = {
  type: "pageBreak",
  props: empty,
  defaultPagination: { breakAfter: true },
  layout: () => ({ height: 0, paint() {} }),
};

export const divider: ComponentDefinition<{
  thickness: number | string;
  color?: string;
  lineStyle: "solid" | "dashed" | "dotted";
}> = {
  type: "divider",
  props: z
    .object({
      thickness: z.union([z.number(), z.string()]).default(0.75),
      color: z.string().optional(),
      lineStyle: z.enum(["solid", "dashed", "dotted"]).default("solid"),
    })
    .strict(),
  defaultLayout: { marginTop: "4pt", marginBottom: "4pt" },
  layout(node, ctx, box) {
    const t = toPt(node.props.thickness, "pt", `${node.sourcePath}.props.thickness`);
    if (t <= 0)
      throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", "Divider thickness must be positive", {
        path: `${node.sourcePath}.props.thickness`,
        componentId: node.id,
      });
    const ls = node.props.lineStyle;
    return {
      height: t,
      paint(p, x, y) {
        p.draw({
          kind: "line",
          x1: x,
          y1: y + t / 2,
          x2: x + box.width,
          y2: y + t / 2,
          stroke: node.props.color ?? node.style.color,
          lineWidth: t,
          dash: ls === "dashed" ? [t * 3, t * 2] : ls === "dotted" ? [t, t] : undefined,
          opacity: node.style.opacity,
        });
      },
    };
  },
};
