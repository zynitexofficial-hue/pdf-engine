import type { Block, CompiledNode, LayoutContext } from "../components/types.js";
import { ZynPDFError } from "../errors/index.js";
import type { Edges } from "../units/index.js";
import { absolutize, EPS } from "./box.js";
import { Painter, sortOps } from "./painter.js";
import type { PlanPage, RenderPlan } from "./plan.js";

export interface PageVars {
  current: number;
  total: number;
  isFirst: boolean;
  isLast: boolean;
  isOdd: boolean;
  isEven: boolean;
}

export interface PageRegions {
  header: CompiledNode[];
  footer: CompiledNode[];
  background: CompiledNode[];
  overlay: CompiledNode[];
}

export interface PageSetup {
  width: number;
  height: number;
  margin: Edges;
  headerGap: number;
  footerGap: number;
  /** Receipt mode: one page whose height fits the content. */
  continuous: boolean;
  maxHeight: number;
  maxPages: number;
}

const MAX_PASSES = 4;

/** Horizontal offset for top-level blocks narrower than the content width (layout.alignSelf). */
function alignDx(b: Block, cw: number): number {
  const room = cw - b.margin.left - b.margin.right - b.width;
  const a = b.node.layout.alignSelf;
  return a === "center" ? room / 2 : a === "end" ? room : 0;
}

/** Stacked blocks of a page region (header, footer, background, overlay). */
function regionBlocks(nodes: CompiledNode[], ctx: LayoutContext, setup: PageSetup) {
  const cw = setup.width - setup.margin.left - setup.margin.right;
  const flow: Block[] = [];
  const abs: Block[] = [];
  for (const n of nodes) {
    if (n.layout.position === "absolute")
      abs.push(absolutize(ctx.layoutChild(n, n.layout.anchor === "page" ? setup.width : cw), ctx));
    else flow.push(ctx.layoutChild(n, cw));
  }
  const height = flow.reduce((h, b) => h + b.margin.top + b.height + b.margin.bottom, 0);
  return {
    height,
    paint(p: Painter, x: number, y: number) {
      for (const b of flow) {
        y += b.margin.top;
        b.paint(p, x + b.margin.left + alignDx(b, cw), y);
        y += b.height + b.margin.bottom;
      }
      for (const b of abs) b.paint(p, 0, 0);
    },
  };
}

/**
 * Place body blocks onto pages. Header/footer reserve space first; page-dependent regions are
 * re-laid out until `page.total` is stable (bounded passes).
 */
export function paginate(
  body: Block[],
  regionsFor: (vars: PageVars) => PageRegions,
  ctx: LayoutContext,
  setup: PageSetup,
): RenderPlan {
  let total = 1;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const plan = runPass(body, regionsFor, ctx, setup, total);
    if (plan.pages.length === total) return plan;
    total = plan.pages.length;
  }
  throw new ZynPDFError(
    "PAGINATION_ERROR",
    `Pagination did not converge after ${MAX_PASSES} passes (page-dependent headers/footers keep changing the page count)`,
  );
}

function runPass(
  body: Block[],
  regionsFor: (v: PageVars) => PageRegions,
  ctx: LayoutContext,
  setup: PageSetup,
  total: number,
): RenderPlan {
  const pages: PlanPage[] = [];
  const { margin } = setup;
  const cw = setup.width - margin.left - margin.right;
  let painter!: Painter;
  let cursor = 0;
  let bottom = 0;
  let empty = true;
  let warnedBreak = false;
  const pending: (() => void)[] = []; // footer/background/overlay painters for the current page

  const vars = (n: number): PageVars => ({
    current: n,
    total,
    isFirst: n === 1,
    isLast: n === total,
    isOdd: n % 2 === 1,
    isEven: n % 2 === 0,
  });

  const finishPage = () => {
    for (const f of pending.splice(0)) f();
  };

  const newPage = () => {
    ctx.checkAbort();
    if (pages.length) finishPage();
    if (pages.length >= setup.maxPages)
      throw new ZynPDFError("RESOURCE_LIMIT_EXCEEDED", `Maximum page count (${setup.maxPages}) exceeded`);
    const n = pages.length + 1;
    const r = regionsFor(vars(n));
    const header = regionBlocks(r.header, ctx, setup);
    const footer = regionBlocks(r.footer, ctx, setup);
    let height = setup.height;
    if (setup.continuous) {
      const bodyH = body
        .filter((b) => !b.absolute)
        .reduce((h, b) => h + b.margin.top + b.height + b.margin.bottom, 0);
      height =
        margin.top +
        header.height +
        (header.height ? setup.headerGap : 0) +
        bodyH +
        (footer.height ? setup.footerGap : 0) +
        footer.height +
        margin.bottom;
      if (height > setup.maxHeight + EPS)
        throw new ZynPDFError(
          "CONTENT_OVERFLOW",
          `Receipt height ${height.toFixed(1)}pt exceeds document.maxHeight (${setup.maxHeight.toFixed(1)}pt)`,
        );
    }
    const contentBox = {
      x: margin.left,
      y: margin.top,
      width: cw,
      height: height - margin.top - margin.bottom,
    };
    const top = contentBox.y + header.height + (header.height ? setup.headerGap : 0);
    bottom = contentBox.y + contentBox.height - footer.height - (footer.height ? setup.footerGap : 0);
    if (bottom - top < 1)
      throw new ZynPDFError("LAYOUT_ERROR", `Header and footer leave no room for body content on page ${n}`);
    const page: PlanPage = {
      number: n,
      width: setup.width,
      height,
      contentBox,
      bodyBox: { x: margin.left, y: top, width: cw, height: bottom - top },
      ops: [],
      regions: [],
    };
    pages.push(page);
    painter = new Painter(page);
    header.paint(painter, contentBox.x, contentBox.y);
    pending.push(() =>
      footer.paint(new Painter(page), contentBox.x, bottom + (footer.height ? setup.footerGap : 0)),
    );
    pending.push(() =>
      regionBlocks(r.background, ctx, setup).paint(
        new Painter(page, "background"),
        contentBox.x,
        contentBox.y,
      ),
    );
    pending.push(() =>
      regionBlocks(r.overlay, ctx, setup).paint(new Painter(page, "overlay"), contentBox.x, contentBox.y),
    );
    cursor = top;
    empty = true;
  };

  const place = (b: Block) => {
    b.paint(painter, margin.left + b.margin.left + alignDx(b, cw), cursor + b.margin.top);
    cursor += b.margin.top + b.height + b.margin.bottom;
    empty = false;
  };

  newPage();
  const queue = [...body];
  for (let i = 0; i < queue.length; i++) {
    let b = queue[i]!;
    if (b.absolute) {
      b.paint(painter, 0, 0);
      continue;
    }
    const pg = b.node.pagination;
    if (setup.continuous) {
      if ((b.forcedBreak || pg.breakBefore || pg.breakAfter) && !warnedBreak) {
        warnedBreak = true;
        ctx.diagnostics.warn(
          "PAGINATION_ERROR",
          "Page breaks are ignored in receipt mode",
          b.node.sourcePath,
          b.node.id,
        );
      }
      place(b);
      continue;
    }
    if (pg.breakBefore && b.fragment === 0 && !empty) newPage();
    for (let guard = 0; ; guard++) {
      if (guard > setup.maxPages + 2)
        throw new ZynPDFError("PAGINATION_ERROR", "Pagination made no progress", {
          path: b.node.sourcePath,
          componentId: b.node.id,
        });
      const avail = bottom - cursor - b.margin.top;
      const fits = b.height <= avail + EPS;
      // keepWithNext: move to a new page if the next block cannot start on this page.
      const next = queue[i + 1];
      if (fits && !b.forcedBreak && pg.keepWithNext && next && !next.absolute && !empty) {
        const after = avail - b.height - b.margin.bottom - next.margin.top;
        const startsHere = next.height <= after + EPS || !!next.split?.(after);
        if (!startsHere) {
          newPage();
          continue;
        }
      }
      if (fits && !b.forcedBreak) {
        place(b);
        break;
      }
      const parts = b.split?.(avail);
      if (parts) {
        place(parts[0]);
        newPage();
        b = parts[1];
        continue;
      }
      if (fits) {
        place(b);
        break;
      }
      if (!empty) {
        newPage();
        continue;
      }
      // Fresh page and still too tall, with no valid split point.
      if (pg.overflow === "clip") {
        ctx.diagnostics.warn(
          "CONTENT_OVERFLOW",
          `Content (${b.height.toFixed(1)}pt) is taller than the page body (${avail.toFixed(1)}pt) and was clipped`,
          b.node.sourcePath,
          b.node.id,
        );
        const page = painter.page;
        painter.clip(page.bodyBox, () => place(b));
        break;
      }
      throw new ZynPDFError(
        "CONTENT_OVERFLOW",
        `Content (${b.height.toFixed(1)}pt) is taller than the page body (${avail.toFixed(1)}pt) and cannot be split; allow splitting or set pagination.overflow to "clip"`,
        { path: b.node.sourcePath, componentId: b.node.id },
      );
    }
    if (pg.breakAfter && i < queue.length - 1) newPage();
  }
  finishPage();
  for (const p of pages) sortOps(p.ops);
  return { pages };
}
