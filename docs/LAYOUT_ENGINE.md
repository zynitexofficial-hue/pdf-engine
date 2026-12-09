# Layout engine

## Box model

Margin → border → padding → content. `width` and `height` set the **border box**. Margins never collapse.

## Width

- Inside stacks: `auto` fills the available width (minus margins). `%` is a share of that available width. `flex` behaves like `auto`.
- Inside rows: 1) fixed and `%` widths are allocated first, 2) `auto` children get their max-content width
  (scaled down proportionally if they don't fit), 3) `flex`/`flex:n`/`layout.flex` share whatever is left.
  If the fixed widths alone exceed the row, a `LAYOUT_ERROR` warning is raised (an error in strict mode).
- `minWidth` and `maxWidth` clamp the result. If padding plus border is wider than the box, that is a `LAYOUT_ERROR`.

## Height

`auto` is the content height. A fixed `height` overrides it. Content taller than a fixed height triggers a
`CONTENT_OVERFLOW` warning (error in strict mode) and stays visible, unless `pagination.overflow: "clip"` is set.
Percentage heights are rejected in flow layout.

## Alignment

Stack: `alignItems`/`alignSelf` = `stretch` (default) | `start` | `center` | `end`, applied to children with explicit widths.
Row: `alignItems` = `start` (default) | `center` | `end` | `stretch` (re-lays out auto-height children at the row height).
`justifyContent` = `start | center | end | space-between | space-around | space-evenly`.

## Positioning

`layout.position: "absolute"` with `x`/`y` (length or %) and `anchor`:
`page` (the whole page), `content` (inside the margins) or `parent` (the default: parent's content box;
for a top-level body node this is the page content area). Absolute nodes take no flow space and are drawn on the
page where their flow position would land (hybrid layout). Within a layer, `zIndex` orders drawing.

## Text

Greedy word wrapping using PDFKit font metrics. A word wider than the line is broken by character.
Line box = `fontSize × lineHeight`, with half-leading above and below. Supported: `textAlign`
(including `justify`, where the last line is not justified), `letterSpacing`, `wordSpacing`, `textIndent`, `underline`, `strike`, `maxLines` + ellipsis.
Standard fonts cover WinAnsi only. Characters a font cannot draw raise `MISSING_GLYPH`.

## Not yet implemented

rotation, overflow on containers, aspect ratio, grid layout, row splitting, vertical alignment inside fixed-height boxes.
