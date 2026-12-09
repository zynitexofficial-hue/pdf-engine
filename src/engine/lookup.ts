import type { InspectedRegion, Inspection } from "./inspect.js";

/** All regions (every page and fragment) for a component id or instance id. */
export function findRegions(inspection: Inspection, id: string): (InspectedRegion & { page: number })[] {
  return inspection.pages.flatMap((p) =>
    p.regions.filter((r) => r.id === id || r.instanceId === id).map((r) => ({ ...r, page: p.number })),
  );
}

/** Regions containing a point on a page, topmost (last drawn) first. */
export function regionsAt(inspection: Inspection, page: number, x: number, y: number): InspectedRegion[] {
  const p = inspection.pages.find((q) => q.number === page);
  if (!p) return [];
  const layer = { background: 0, content: 1, overlay: 2 } as Record<string, number>;
  return p.regions
    .filter((r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height)
    .sort((a, b) => layer[b.layer]! - layer[a.layer]! || b.zIndex - a.zIndex || b.order - a.order);
}
