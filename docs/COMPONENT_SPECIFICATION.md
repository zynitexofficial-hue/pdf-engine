# Components

## Built-in (implemented)

| Type                               | Props                                                                                     | Notes                                                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                             | `value`, `maxLines?`, `ellipsis=true`, `href?`                                            | wraps with real font metrics; `\n` breaks lines; splits across pages by line                                                                                                                                     |
| `paragraph`                        | as `text`                                                                                 | default `marginBottom: 6pt`                                                                                                                                                                                      |
| `heading`                          | as `text` + `level` 1–6                                                                   | sizes 24/20/16/14/12/10, bold, `keepWithNext`                                                                                                                                                                    |
| `link`                             | as `text`, `href` required (http/https/mailto/tel)                                        | blue, underlined                                                                                                                                                                                                 |
| `stack` `column` `box` `container` | —                                                                                         | vertical flow of `children`; splits between or inside children                                                                                                                                                   |
| `row`                              | —                                                                                         | horizontal; fixed/%/auto/flex widths; `gap`, `justifyContent`, `alignItems`; never splits                                                                                                                        |
| `spacer`                           | `size`                                                                                    | vertical space (use `layout.flex` in rows)                                                                                                                                                                       |
| `divider`                          | `thickness=0.75`, `color?`, `lineStyle`                                                   | horizontal rule                                                                                                                                                                                                  |
| `pageBreak`                        | —                                                                                         | forces a new page                                                                                                                                                                                                |
| `rectangle`                        | `fill/stroke/strokeWidth/dash`, `radius`                                                  | needs `layout.height`                                                                                                                                                                                            |
| `ellipse`                          | paint props                                                                               | needs `layout.height`                                                                                                                                                                                            |
| `circle`                           | paint props, `radius`                                                                     |                                                                                                                                                                                                                  |
| `line`                             | `from?`, `to?`, `stroke`, `strokeWidth`, `dash?`                                          | defaults to a full-width horizontal line                                                                                                                                                                         |
| `polygon`                          | paint props, `points` (≥3)                                                                |                                                                                                                                                                                                                  |
| `path`                             | paint props, `d` (SVG path data), `scale`, `height`                                       |                                                                                                                                                                                                                  |
| `image`                            | `src`, `fit` = contain\|cover\|stretch, `align`, `valign`                                 | PNG/JPEG. Auto width = pixel width in pt, capped by the available width; auto height keeps the aspect ratio. `style.borderRadius` clips the corners, `style.opacity` applies. Identical bytes are embedded once. |
| `svg`                              | `src` or `content`, `preserveAspectRatio`                                                 | sanitised SVG drawn as vectors (svg-to-pdfkit); size comes from width/height or the viewBox (px → pt)                                                                                                            |
| `qrcode`                           | `value`, `size=25mm`, `errorCorrection` L/M/Q/H, `quietZone=4`, `color`, `background`     | vector modules, one path                                                                                                                                                                                         |
| `barcode`                          | `format`, `value`, `height=12mm`, `moduleWidth=0.33mm`, `showText`, `color`, `background` | `code128 code39 ean13 ean8 upca upce itf itf14 datamatrix pdf417` via bwip-js, as vectors; data is validated for each symbology (EAN/UPC check digits are added)                                                 |
| `component`                        | `name`, `parameters`                                                                      | expands a local or registered JSON component                                                                                                                                                                     |

Every component also accepts `style.backgroundColor`, borders (per side, solid/dashed/dotted) and `borderRadius`, drawn around its border box.

## Custom components (trusted code)

```ts
engine.registerComponent({
  type: "badge",
  props: z.object({ label: z.string() }).strict(),
  defaultStyle: { fontSize: 8 },
  layout(node, ctx, box) {
    return {
      height: 12,
      paint(p, x, y) {
        p.draw({ kind: "rect", x, y, w: box.width, h: 12, radius: 6, fill: "#EEE" });
      },
    };
  },
});
```

Set `shrinkToFit: true` (plus `intrinsicWidth`) for content that should keep its natural width when `width` is auto.

`layout` must be pure: it measures and returns `Content`. `paint` may only emit `DrawOp`s. A JSON template can only refer to registered types; it cannot add executable components.
JSON components: `engine.registerComponent({ type: "company-header", template: { parameters, body } })`.

## Not yet implemented

table, lists, key-value grid, description list, summary, icon, signature, badge, label, stamp, watermark,
charts, rich/inline text, grid, page number shorthand, TOC, internal links. See [ROADMAP.md](ROADMAP.md).
