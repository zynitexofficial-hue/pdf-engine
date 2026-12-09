import type { z } from "zod";
import type { Diagnostics } from "../errors/index.js";
import type { AssetContext } from "../assets/assets.js";
import type { FontContext } from "../fonts/fonts.js";
import type { Painter } from "../layout/painter.js";
import type { LayoutProps, PaginationProps, Style } from "../schema/document.js";
import type { ResolvedStyle } from "../styles/resolve.js";
import type { Unit } from "../units/index.js";

/** A node after binding, conditions, repetition, component expansion and style resolution. */
export interface CompiledNode<P = Record<string, unknown>> {
  id: string;
  instanceId: string;
  type: string;
  sourcePath: string;
  props: P;
  layout: LayoutProps;
  style: ResolvedStyle;
  pagination: PaginationProps;
  children: CompiledNode[];
  metadata?: Record<string, unknown>;
}

/**
 * Measured content of one component at a fixed content width. Produced by `layout()`, it carries
 * no PDF state: `paint()` only emits renderer-independent draw ops.
 */
export interface Content {
  height: number;
  /** Emit draw ops with the content box's top-left at (x, y). */
  paint(p: Painter, x: number, y: number): void;
  /** Split so the first part fits `avail` height. Return null when no valid break exists. */
  split?(avail: number): [Content, Content] | null;
  /** True when the content contains an explicit page break. */
  forcedBreak?: boolean;
}

export interface LayoutContext {
  fonts: FontContext;
  assets: AssetContext;
  unit: Unit;
  diagnostics: Diagnostics;
  /** Lay out a child node (box model applied) inside `availWidth`. */
  layoutChild(node: CompiledNode, availWidth: number, opts?: { width?: number; height?: number }): Block;
  checkAbort(): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registry: ReadonlyMap<string, ComponentDefinition<any>>;
  edges(
    node: CompiledNode,
    key: "margin" | "padding",
  ): { top: number; right: number; bottom: number; left: number };
}

export interface Block {
  node: CompiledNode;
  /** Border-box size. */
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  absolute: boolean;
  forcedBreak: boolean;
  fragment: number;
  paint(p: Painter, x: number, y: number): void;
  split?(avail: number): [Block, Block] | null;
}

export interface ComponentDefinition<P = Record<string, unknown>> {
  /** Component type used in JSON `type`. */
  type: string;
  /** Validates (and may default) `props` after data binding. */
  props?: z.ZodType<P>;
  defaultStyle?: Style | ((props: P) => Style);
  defaultLayout?: LayoutProps;
  defaultPagination?: PaginationProps;
  /** Whether `children` are allowed. Defaults to false. */
  acceptsChildren?: boolean;
  /** Measure and lay out content for a given content-box width (and optional fixed height). */
  layout(node: CompiledNode<P>, ctx: LayoutContext, box: { width: number; height?: number }): Content;
  /** With an `auto` width, size to `intrinsicWidth` (capped by the available width) instead of filling it. */
  shrinkToFit?: boolean;
  /** Max-content width, used by `auto` widths in rows. Defaults to 0. */
  intrinsicWidth?(node: CompiledNode<P>, ctx: LayoutContext): number;
}
