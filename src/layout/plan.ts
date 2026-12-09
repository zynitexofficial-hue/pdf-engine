import type { ResolvedStyle } from "../styles/resolve.js";

type Paint = {
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  dash?: [number, number];
  opacity?: number;
};

/** Renderer-independent drawing instructions. Coordinates: points, origin top-left of the page, y down. */
export type DrawOp =
  | {
      kind: "text";
      x: number;
      /** Alphabetic baseline. */
      y: number;
      text: string;
      font: string;
      size: number;
      color: string;
      opacity: number;
      width: number;
      letterSpacing: number;
      wordSpacing: number;
      underline: boolean;
      strike: boolean;
      link?: string;
    }
  | ({ kind: "rect"; x: number; y: number; w: number; h: number; radius: number } & Paint)
  | ({ kind: "ellipse"; cx: number; cy: number; rx: number; ry: number } & Paint)
  | ({ kind: "line"; x1: number; y1: number; x2: number; y2: number } & Paint)
  | ({ kind: "polygon"; points: [number, number][] } & Paint)
  | ({ kind: "path"; d: string; x: number; y: number; scale: number } & Paint)
  | {
      kind: "image";
      x: number;
      y: number;
      w: number;
      h: number;
      data: Buffer;
      fit: "contain" | "cover" | "stretch";
      align: "left" | "center" | "right";
      valign: "top" | "center" | "bottom";
      radius: number;
      opacity: number;
    }
  | {
      kind: "svg";
      x: number;
      y: number;
      w: number;
      h: number;
      svg: string;
      preserveAspectRatio: string;
      opacity: number;
    }
  | { kind: "clip"; x: number; y: number; w: number; h: number; ops: PlannedOp[] };

export interface PlannedOp {
  op: DrawOp;
  layer: number;
  zIndex: number;
  order: number;
  instanceId: string;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Region extends Rect {
  id: string;
  instanceId: string;
  type: string;
  sourcePath: string;
  parentId?: string;
  contentBox: Rect;
  layer: "background" | "content" | "overlay";
  zIndex: number;
  order: number;
  fragment: { index: number; continues: boolean };
  style: ResolvedStyle;
}

export interface PlanPage {
  number: number;
  width: number;
  height: number;
  contentBox: Rect;
  bodyBox: Rect;
  ops: PlannedOp[];
  regions: Region[];
}

export interface RenderPlan {
  pages: PlanPage[];
}
