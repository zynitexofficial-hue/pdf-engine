# Pagination engine

Each page starts by laying out the header and footer, which reserves their space. The body area is what remains.

Placing a body block:

1. `breakBefore` on a non-empty page → start a new page.
2. `keepWithNext`: if the next block cannot start on this page, move this block to a new page.
3. If it fits (and contains no forced break), place it.
4. Otherwise try `split(available)`. Text splits by line (with `minLinesBeforeBreak` and `minLinesAfterBreak`, both default 2).
   Stacks split between children or inside a splittable child. `keepTogether`, `allowSplit: false`, fixed heights and rows do not split.
   A continuation fragment drops its top margin. Inspection marks fragments with `fragment.index` and `fragment.continues`.
5. If it cannot split and the page is not empty, start a new page and retry.
6. If it is on a fresh page and still does not fit: `overflow: "clip"` clips it to the body box (with a warning).
   Anything else raises `CONTENT_OVERFLOW`. Content is never silently truncated.

Forward progress is guaranteed: every split places a non-empty head, and `limits.maxPages` (default 2000) stops runaway documents.

**Page totals.** Page-dependent regions are re-laid out until `page.total` matches the actual page count. This runs at most 4 passes;
if it hasn't converged by then, a `PAGINATION_ERROR` is thrown.

**Receipt mode** (`pageSize.height: "auto"`): one page whose height is margins + header + body + footer, checked against
`document.maxHeight`. Page breaks are ignored, with a warning (an error in strict mode).

Not yet implemented: page sections, per-page sizes and margins, odd/even layouts (beyond `when`), repeating table headers.
