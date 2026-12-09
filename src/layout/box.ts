import type { Block, CompiledNode, Content, LayoutContext } from "../components/types.js";
import { ZynPDFError } from "../errors/index.js";
import type { ResolvedStyle } from "../styles/resolve.js";
import { parseDimension, resolveDimension, toEdges, toPt, type Edges, type Length } from "../units/index.js";
import type { Painter } from "./painter.js";
import type { Rect } from "./plan.js";

export const EPS = 0.01;

export function edgesOf(node: CompiledNode, key: "margin" | "padding", ctx: LayoutContext): Edges {
  const l = node.layout;
  const base = toEdges(l[key], ctx.unit, `${node.sourcePath}.layout.${key}`);
  for (const side of ["top", "right", "bottom", "left"] as const) {
    const k = `${key}${side[0]!.toUpperCase()}${side.slice(1)}` as keyof typeof l;
    const v = l[k] as Length | undefined;
    if (v !== undefined) base[side] = toPt(v, ctx.unit, `${node.sourcePath}.layout.${k}`);
  }
  return base;
}

/** Draw background and borders of a border box. */
export function paintDecorations(p: Painter, s: ResolvedStyle, r: Rect): void {
  const b = s.border;
  const dash = (st: string, w: number): [number, number] | undefined =>
    st === "dashed" ? [w * 3, w * 2] : st === "dotted" ? [w, w] : undefined;
  if (s.backgroundColor)
    p.draw({
      kind: "rect",
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
      radius: s.borderRadius,
      fill: s.backgroundColor,
      opacity: s.opacity,
    });
  const uniform = (["right", "bottom", "left"] as const).every(
    (k) => b[k].width === b.top.width && b[k].color === b.top.color && b[k].style === b.top.style,
  );
  if (uniform && b.top.width > 0) {
    const w = b.top.width;
    p.draw({
      kind: "rect",
      x: r.x + w / 2,
      y: r.y + w / 2,
      w: r.width - w,
      h: r.height - w,
      radius: Math.max(0, s.borderRadius - w / 2),
      stroke: b.top.color,
      lineWidth: w,
      dash: dash(b.top.style, w),
      opacity: s.opacity,
    });
    return;
  }
  const line = (side: keyof typeof b, x1: number, y1: number, x2: number, y2: number) => {
    const { width: w, color, style } = b[side];
    if (w > 0)
      p.draw({
        kind: "line",
        x1,
        y1,
        x2,
        y2,
        stroke: color,
        lineWidth: w,
        dash: dash(style, w),
        opacity: s.opacity,
      });
  };
  line("top", r.x, r.y + b.top.width / 2, r.x + r.width, r.y + b.top.width / 2);
  line(
    "bottom",
    r.x,
    r.y + r.height - b.bottom.width / 2,
    r.x + r.width,
    r.y + r.height - b.bottom.width / 2,
  );
  line("left", r.x + b.left.width / 2, r.y, r.x + b.left.width / 2, r.y + r.height);
  line("right", r.x + r.width - b.right.width / 2, r.y, r.x + r.width - b.right.width / 2, r.y + r.height);
}

interface BoxInput {
  node: CompiledNode;
  ctx: LayoutContext;
  width: number;
  margin: Edges;
  inset: Edges; // padding + border
  fixedHeight?: number; // border-box
  minHeight: number;
  maxHeight: number;
}

function makeBlock(b: BoxInput, content: Content, fragment: number): Block {
  const { node, inset, width, ctx } = b;
  const vInset = inset.top + inset.bottom;
  const natural = content.height + vInset;
  let height = b.fixedHeight ?? Math.min(Math.max(natural, b.minHeight), b.maxHeight);
  const clip = node.pagination.overflow === "clip";
  if (natural > height + EPS) {
    ctx.diagnostics.warn(
      "CONTENT_OVERFLOW",
      clip
        ? `Content (${natural.toFixed(1)}pt) was clipped to the box height (${height.toFixed(1)}pt)`
        : `Content (${natural.toFixed(1)}pt) exceeds the box height (${height.toFixed(1)}pt); set pagination.overflow to "clip" to clip it`,
      node.sourcePath,
      node.id,
    );
  }
  if (b.fixedHeight === undefined && height < natural && !clip) height = natural;
  const canSplit =
    b.fixedHeight === undefined &&
    content.split &&
    node.pagination.keepTogether !== true &&
    node.pagination.allowSplit !== false;
  const block: Block = {
    node,
    width,
    height,
    margin: fragment > 0 ? { ...b.margin, top: 0 } : b.margin,
    absolute: false,
    forcedBreak: !!content.forcedBreak,
    fragment,
    paint(p, x, y) {
      const box = { x, y, width, height };
      const cbox = {
        x: x + inset.left,
        y: y + inset.top,
        width: width - inset.left - inset.right,
        height: height - vInset,
      };
      p.region(node, box, cbox, { index: fragment, continues: false }, () => {
        paintDecorations(p, node.style, box);
        if (clip && natural > height + EPS) p.clip(cbox, () => content.paint(p, cbox.x, cbox.y));
        else content.paint(p, cbox.x, cbox.y);
      });
    },
  };
  if (canSplit || content.forcedBreak) {
    block.split = (avail) => {
      const parts = content.split?.(avail - vInset);
      if (!parts) return null;
      const head = makeBlock({ ...b, minHeight: 0 }, parts[0], fragment);
      const tail = makeBlock(b, parts[1], fragment + 1);
      const paintHead = head.paint;
      head.paint = (p, x, y) => {
        paintHead(p, x, y);
        const r = p.page.regions.findLast((r) => r.instanceId === node.instanceId);
        if (r) r.fragment.continues = true;
      };
      return [head, tail];
    };
  }
  return block;
}

/** Apply the box model (margin, border, padding, width/height constraints) around a component. */
export function layoutBox(
  node: CompiledNode,
  ctx: LayoutContext,
  availWidth: number,
  layoutContent: (box: { width: number; height?: number }) => Content,
  opts: { width?: number; height?: number; intrinsic?: number } = {},
): Block {
  ctx.checkAbort();
  const l = node.layout;
  const p = `${node.sourcePath}.layout`;
  const margin = edgesOf(node, "margin", ctx);
  const pad = edgesOf(node, "padding", ctx);
  const b = node.style.border;
  const inset = {
    top: pad.top + b.top.width,
    right: pad.right + b.right.width,
    bottom: pad.bottom + b.bottom.width,
    left: pad.left + b.left.width,
  };
  const room = availWidth - margin.left - margin.right;

  let width: number;
  if (opts.width !== undefined) width = opts.width - margin.left - margin.right;
  else
    width =
      resolveDimension(parseDimension(l.width, ctx.unit, `${p}.width`), room) ??
      (opts.intrinsic !== undefined ? Math.min(room, opts.intrinsic + inset.left + inset.right) : room);
  const minW =
    l.minWidth !== undefined
      ? (resolveDimension(parseDimension(l.minWidth, ctx.unit, `${p}.minWidth`), room) ?? 0)
      : 0;
  const maxW =
    l.maxWidth !== undefined
      ? (resolveDimension(parseDimension(l.maxWidth, ctx.unit, `${p}.maxWidth`), room) ?? Infinity)
      : Infinity;
  width = Math.min(Math.max(width, minW), maxW);
  const contentWidth = width - inset.left - inset.right;
  if (contentWidth < 0)
    throw new ZynPDFError(
      "LAYOUT_ERROR",
      `Not enough width: padding and borders (${(inset.left + inset.right).toFixed(1)}pt) exceed the box width (${width.toFixed(1)}pt)`,
      { path: node.sourcePath, componentId: node.id },
    );

  const hDim = parseDimension(l.height, ctx.unit, `${p}.height`);
  if (hDim.kind === "percent")
    throw new ZynPDFError(
      "LAYOUT_ERROR",
      "Percentage heights are only supported for absolutely positioned components",
      { path: `${p}.height`, componentId: node.id },
    );
  let fixedHeight = hDim.kind === "pt" ? hDim.value : opts.height;
  const minHeight = l.minHeight !== undefined ? toPt(l.minHeight, ctx.unit, `${p}.minHeight`) : 0;
  const maxHeight = l.maxHeight !== undefined ? toPt(l.maxHeight, ctx.unit, `${p}.maxHeight`) : Infinity;
  if (fixedHeight !== undefined) fixedHeight = Math.min(Math.max(fixedHeight, minHeight), maxHeight);
  const contentHeight =
    fixedHeight !== undefined ? Math.max(0, fixedHeight - inset.top - inset.bottom) : undefined;
  const content = layoutContent({ width: contentWidth, height: contentHeight });
  return makeBlock({ node, ctx, width, margin, inset, fixedHeight, minHeight, maxHeight }, content, 0);
}

/** Wrap a block positioned absolutely within its anchor frame (resolved at paint time). */
export function absolutize(block: Block, ctx: LayoutContext): Block {
  const l = block.node.layout;
  const anchor = l.anchor ?? "parent";
  const coord = (v: Length | undefined, ref: number, key: string) => {
    const d = parseDimension(v ?? 0, ctx.unit, `${block.node.sourcePath}.layout.${key}`);
    return resolveDimension(d, ref) ?? 0;
  };
  return {
    ...block,
    absolute: true,
    split: undefined,
    forcedBreak: false,
    paint(p) {
      const f = p.frames[anchor];
      block.paint(
        p,
        f.x + coord(l.x, f.width, "x") + block.margin.left,
        f.y + coord(l.y, f.height, "y") + block.margin.top,
      );
    },
  };
}
