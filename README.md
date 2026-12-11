# ZynPDF — Zynitex PDF Engine

[![npm](https://img.shields.io/npm/v/@zynitex/pdf-engine)](https://www.npmjs.com/package/@zynitex/pdf-engine)
[![license](https://img.shields.io/npm/l/@zynitex/pdf-engine)](LICENSE)

Typed, JSON-driven PDF generation for Node.js, built on PDFKit. Describe the document as JSON (or typed TypeScript), pass your
data, and get a PDF back. No browser, no external services.

Good for invoices, payslips, receipts (including thermal rolls), reports, certificates and labels.

## Install

```bash
npm install @zynitex/pdf-engine
```

Requires Node.js 22 or later. Works with both `import` and `require`, and ships its own TypeScript types.

## Quick start

```ts
import { renderCustomPdf, type CustomDocDefinition } from "@zynitex/pdf-engine";

const invoice: CustomDocDefinition = {
  pageSize: "A4",
  margins: { top: 60, right: 40, bottom: 50, left: 40 },
  footer: { blocks: [{ type: "text", text: "Page {{$page}} of {{$pages}}", align: "center", fontSize: 8 }] },
  content: [
    { type: "text", text: "Invoice #{{number}}", bold: true, fontSize: 18 },
    {
      type: "table",
      widths: ["*", 80],
      headerRows: 1,
      layout: { rowStyles: { 0: { fillColor: "#eee", bold: true } } },
      body: [
        ["Item", { text: "Amount", align: "right" }],
        {
          isIterable: true,
          iterableKey: "items",
          content: ["{{name}}", { text: "{{amount | number:2}}", align: "right" }],
        },
      ],
    },
  ],
};

const data = { number: "INV-001", items: [{ name: "Tea", amount: 40 }] };

const pdf = await renderCustomPdf(invoice, data); // a Buffer
await renderCustomPdf(invoice, data, "invoice.pdf"); // or write straight to a file
```

`renderCustomPdf(definition, data?, outputPathOrOptions?)` returns the PDF as a `Buffer`. The third argument is either an output
path or an options object:

| option       | default | what it does                                                                                       |
| ------------ | ------- | -------------------------------------------------------------------------------------------------- |
| `outputPath` | —       | Also write the PDF to this file.                                                                   |
| `allowFiles` | `false` | Let image and font paths read local files. Leave off when templates come from users.               |
| `onWarning`  | —       | Called for problems that don't stop rendering, such as a broken image replaced by its placeholder. |

An invalid definition throws an `Error` that lists every problem with its path, e.g. `content[2].text`.

## Type safety

- In TypeScript, type a template as `CustomDocDefinition`. Typos and wrong values are compile errors, and every prop has hover docs.
  `BlockOf<"table">` and the other exported types help when building templates in code.
- Templates stored as `.json` get editor autocomplete through `"$schema": "node_modules/@zynitex/pdf-engine/schemas/document.schema.json"`.
- At runtime every definition is validated first, and unknown keys are rejected, so JSON from users is safe to pass in.

### Typed placeholders

TypeScript can't look inside a string like `"{{grand | currency:EURO:2}}"`, so that typo would only show up when rendering.
Build placeholders with the typed helpers instead. They return exactly the same string, but typos are compile errors and editors
autocomplete them:

```ts
import { currency, datetime, number, field } from "@zynitex/pdf-engine";

{ type: "text", text: currency("grand", "EUR", 2) }          // "{{grand | currency:EUR:2}}"
{ type: "text", text: `Total: ${number("total", 2)}` }
currency("grand", "EURO", 2);                                // ✗ compile error: not an ISO currency code
```

Helpers: `field`, `number`, `currency` (all 162 ISO codes), `percent`, `date`, `time`, `datetime`, `upper`, `lower`, `title`, `trim`,
`truncate`, `fallback` (the `default` formatter), `pad`, `join`, `yesno`. Data paths are plain strings and are not checked
against your data's shape.

## Blocks

Every block has a `type`. Every block also accepts `marginTop/Right/Bottom/Left`, `showIf`, `style`, `pageBreak: "before" | "after"`
and `absolutePosition: { x, y }`.

| type                                  | what it does                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                                | Wrapped text. Text style props, plus `backgroundColor`, `border*`, `padding*`, `link`. Splits across pages.                                                                                                                                                                                   |
| `image`                               | PNG/JPEG from a data: URL, http(s) URL or (with `allowFiles`) a file path. Accepts `width`, `height`, `fit`, `align`. A missing or broken image draws a grey picture placeholder and calls `onWarning`; set `placeholder: false` to make it an error instead.                                 |
| `svg`                                 | Inline SVG markup, sanitised.                                                                                                                                                                                                                                                                 |
| `qr`                                  | Vector QR code: `value`, `size`, `color`, `errorCorrection`.                                                                                                                                                                                                                                  |
| `barcode`                             | Vector barcode, any bwip-js `format` (default `code128`).                                                                                                                                                                                                                                     |
| `line`, `rect`, `spacer`, `pageBreak` | Simple shapes and spacing.                                                                                                                                                                                                                                                                    |
| `columns`                             | Side-by-side block lists. `widths` take points, `"30%"` or `"*"`; `mode: "spaceBetween"` is supported.                                                                                                                                                                                        |
| `stack`                               | A group of blocks with a shared style, background or border.                                                                                                                                                                                                                                  |
| `repeat`                              | Repeats `blocks` for each item of the array at `iterableKey`.                                                                                                                                                                                                                                 |
| `keyValueGrid`                        | Label/value pairs in one or more columns.                                                                                                                                                                                                                                                     |
| `table`                               | `widths`, `body` rows, `headerRows` (repeated on every page unless `repeatHeader: false`), `colSpan`, cells containing `blocks`, `defaultCell`, `layout.border` (`all`, `horizontal`, `outer`, `none`), line colours, `rowStyles`, `zebraColor`. Splits across pages by row.                  |
| `signature`                           | `signatories: [{ image?, name?, title?, date? }]`, each with a signing line. Pinned to the bottom of the page just above the footer (moves to a new page if there is no room); `position: "inline"` keeps it in the flow. `align`, `signatureWidth`, `imageHeight`, `textAlign`, `lineColor`. |

**Text style** (inherited from `defaultStyle`, then containers such as tables and columns): `font`, `fontSize`, `bold`, `italic`,
`color`, `align` (`left`/`center`/`right`/`justify`), `lineGap`, `characterSpacing`, `underline`, `strike`, `opacity`.
Reusable named styles go in `styles` and are picked with `style: "name"` or `style: ["a", "b"]`.

## Data

- **Placeholders**: `{{customer.name}}` or `{{items[0].price}}`. A missing value renders as an empty string.
- **Formatters**: `{{amount | number:2}}`, `currency:INR:2` (shows the symbol, e.g. ₹ $ ₦; add `:symbol`, `:code` or `:name` for `US$`, `USD` or words), `percent`, `date:long`, `time`, `datetime`, `upper`, `lower`, `title`,
  `trim`, `truncate:20`, `default:'—'`, `pad:4`, `join:', '`, `yesno`. Number and date formatting follows the document's `locale`
  and `timezone`.
- **Loops**: inside a `repeat` block or an iterable table row, the item's fields are available directly, along with `{{this}}`,
  `{{$index}}` (counts from 0) and `{{$number}}` (counts from 1).
- **Conditions**: `showIf: "paid"`, `"!notes"`, `"total > 1000"`, `"status == 'void'"`.
- **Header, footer and page numbers**: `{{$page}}` and `{{$pages}}`.

## Document options

- `pageSize`: `"A3"`, `"A4"`, `"A5"`, `"A6"`, `"LETTER"`, `"LEGAL"`, or `{ width, height }` in points.
  Use `mm()` to convert. A height of `"auto"` gives a single page exactly as tall as its content, for thermal receipts.
- Also: `pageOrientation`, `margins`, `info` (PDF metadata), `header`, `footer`, `watermark`, `locale`, `timezone`.
- `watermark`: `{ text?, color, opacity, fontSize, angle, image?: { src, width, height, opacity, angle } }`. Text, an image
  (such as a faint company logo) or both, centred on the page. The image defaults to half the page width and no rotation. An image
  that fails to load is skipped and reported through `onWarning`.
- `pagination`: automatic page numbers. `{ text: "Page {{$page}} of {{$pages}}", position: "bottom-center", margin: 20, numberFrom }`
  plus text style. `numberFrom: 2` makes the second page "Page 1", for example to skip a cover page.
- **Choosing pages**: `header`, `footer`, `pagination` and `watermark` all accept `showOn` (`"all"`, `"first"`, `"last"`,
  `"notFirst"`, `"notLast"`, `"odd"`, `"even"` or `[1, 3]`), `fromPage` and `toPage` (negative counts from the end, so -1 is the last page).
- `fonts`: `{ Noto: { normal, bold?, italic?, boldItalic? } }`. Each entry is a .ttf/.otf as bytes, a data: URL, an http(s) URL,
  or a file path (with `allowFiles`).
- **Symbols and other scripts**: characters a font cannot draw switch automatically to a fallback font. A bundled Noto Sans covers
  every currency symbol (₹ ₦ ₩ ₽ ₺ ₿ ₱ ₪ …), so these work with the default Helvetica. For other scripts such as Devanagari, add a
  font to `fonts` and list it in `fallbackFonts`. Characters no font has show as a box and are reported through `onWarning`.

## Examples

The repository's `examples` folder has complete templates: [payslip](examples/payslip.ts), [multi-page report](examples/report.ts),
[thermal receipt](examples/receipt.ts), and the [same receipt with no data](examples/receipt-static.ts). Run one with
`npx tsx examples/payslip.ts`.

## Running in a server

Rendering is CPU work. For high volume, run it in a worker pool such as [piscina](https://github.com/piscinajs/piscina).
Templates written by users are safe to render; see [SECURITY.md](SECURITY.md) for what is protected and the fixed limits.

## Links

- [Changelog](CHANGELOG.md)
- [Security](SECURITY.md)
- [Issues](https://github.com/zynitexofficial-hue/pdf-engine/issues)

## License

[MIT](LICENSE) © Zynitex. The bundled Noto Sans fallback font is © The Noto Project Authors, under the SIL Open Font License 1.1.
