import type { Diagnostic } from "../errors/index.js";
import type { RenderPlan } from "../layout/plan.js";

export interface InspectedRegion {
  id: string;
  instanceId: string;
  type: string;
  sourcePath: string;
  parentId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  contentBox: { x: number; y: number; width: number; height: number };
  layer: string;
  zIndex: number;
  order: number;
  fragment: { index: number; continues: boolean };
}

export interface Inspection {
  /** Coordinates are PDF points, origin at the page's top-left corner, y increasing downwards. */
  coordinateSystem: "pt-top-left";
  pageCount: number;
  pages: {
    number: number;
    width: number;
    height: number;
    contentBox: InspectedRegion["contentBox"];
    bodyBox: InspectedRegion["contentBox"];
    regions: InspectedRegion[];
  }[];
  warnings: Diagnostic[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const rect = (r: { x: number; y: number; width: number; height: number }) => ({
  x: r2(r.x),
  y: r2(r.y),
  width: r2(r.width),
  height: r2(r.height),
});

export function toInspection(plan: RenderPlan, warnings: Diagnostic[]): Inspection {
  return {
    coordinateSystem: "pt-top-left",
    pageCount: plan.pages.length,
    pages: plan.pages.map((p) => ({
      number: p.number,
      width: r2(p.width),
      height: r2(p.height),
      contentBox: rect(p.contentBox),
      bodyBox: rect(p.bodyBox),
      regions: p.regions.map((r) => ({
        id: r.id,
        instanceId: r.instanceId,
        type: r.type,
        sourcePath: r.sourcePath,
        ...(r.parentId && { parentId: r.parentId }),
        ...rect(r),
        contentBox: rect(r.contentBox),
        layer: r.layer,
        zIndex: r.zIndex,
        order: r.order,
        fragment: r.fragment,
      })),
    })),
    warnings,
  };
}
