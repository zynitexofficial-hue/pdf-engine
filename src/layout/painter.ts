import type { CompiledNode } from "../components/types.js";
import type { DrawOp, PlanPage, PlannedOp, Rect, Region } from "./plan.js";

const LAYERS = { background: 0, content: 1, overlay: 2 } as const;

/** Collects draw ops and inspection regions for one page. */
export class Painter {
  private order = 0;
  private zIndex = 0;
  private parents: string[] = [];
  private sink: PlannedOp[];
  /** Reference frames for absolutely positioned nodes. */
  frames: { page: Rect; content: Rect; parent: Rect };

  constructor(
    readonly page: PlanPage,
    public layer: keyof typeof LAYERS = "content",
  ) {
    this.sink = page.ops;
    this.frames = {
      page: { x: 0, y: 0, width: page.width, height: page.height },
      content: page.contentBox,
      parent: page.contentBox,
    };
  }

  draw(op: DrawOp, instanceId = this.parents.at(-1) ?? ""): void {
    this.sink.push({ op, layer: LAYERS[this.layer], zIndex: this.zIndex, order: this.order++, instanceId });
  }

  /** Paint `fn` inside a clip rectangle. */
  clip(rect: Rect, fn: () => void): void {
    const outer = this.sink;
    const inner: PlannedOp[] = [];
    this.sink = inner;
    try {
      fn();
    } finally {
      this.sink = outer;
    }
    this.draw({ kind: "clip", x: rect.x, y: rect.y, w: rect.width, h: rect.height, ops: inner });
  }

  /** Record a region and paint its subtree with this node as parent and its zIndex applied. */
  region(
    node: CompiledNode,
    box: Rect,
    contentBox: Rect,
    fragment: Region["fragment"],
    fn: () => void,
  ): void {
    const prevZ = this.zIndex;
    const prevFrame = this.frames.parent;
    if (node.layout.zIndex !== undefined) this.zIndex = node.layout.zIndex;
    this.page.regions.push({
      id: node.id,
      instanceId: node.instanceId,
      type: node.type,
      sourcePath: node.sourcePath,
      parentId: this.parents.at(-1),
      ...box,
      contentBox,
      layer: this.layer,
      zIndex: this.zIndex,
      order: this.page.regions.length,
      fragment,
      style: node.style,
    });
    this.parents.push(node.instanceId);
    this.frames.parent = contentBox;
    try {
      fn();
    } finally {
      this.parents.pop();
      this.zIndex = prevZ;
      this.frames.parent = prevFrame;
    }
  }
}

/** Final drawing order: layer, then zIndex, then document order. */
export function sortOps(ops: PlannedOp[]): void {
  ops.sort((a, b) => a.layer - b.layer || a.zIndex - b.zIndex || a.order - b.order);
}
