# Changelog

All notable changes to this package are listed here. The project follows [Semantic Versioning](https://semver.org).

## 1.0.0 — 2026-12-12

First stable release.

### API

- `renderCustomPdf(definition, data?, outputPath | { outputPath, allowFiles, onWarning })` returns the PDF as a `Buffer`.
- `CustomDocDefinition` and a type for every block (`BlockOf<"table">` …). Every definition is validated at runtime with
  readable errors, and unknown keys are rejected.
- JSON Schema at `@zynitex/pdf-engine/schema.json`, for editor autocomplete in `.json` templates (`$schema` is allowed).
- Typed placeholder helpers (`currency("grand", "EUR", 2)`, `number`, `date` …) with an ISO currency code type.
- Ships as both ESM and CommonJS, with type declarations. Requires Node.js 22 or later.

### Blocks

- `text`, `image`, `svg`, `qr`, `barcode`, `line`, `rect`, `spacer`, `pageBreak`, `columns`, `stack`, `repeat`, `keyValueGrid`,
  `table` and `signature`.
- Tables: header rows repeated on each page (`repeatHeader`), `colSpan`, cells holding blocks, `defaultCell`, `rowStyles`,
  zebra rows, and four border modes. Tables and text split across pages.
- Signatures are pinned to the bottom of the page, just above the footer.
- Images: contain, cover or stretch. A missing or broken image draws a placeholder icon and is reported through `onWarning`.

### Data

- `{{path | formatter:arg}}` placeholders with `number`, `currency`, `percent`, `date`, `time`, `datetime`, `upper`, `lower`,
  `title`, `trim`, `truncate`, `default`, `pad`, `join` and `yesno`. Formatting follows the document's `locale` and `timezone`.
- `repeat` blocks and repeating table rows, with `{{$index}}` and `{{$number}}`. `showIf` conditions.

### Pages

- Header, footer, page numbers (`pagination`) and watermark (text and/or image). Each can be limited to certain pages with
  `showOn`, `fromPage` and `toPage`. `numberFrom` skips cover pages in the numbering.
- Named page sizes, custom sizes, landscape, and auto-height pages for thermal receipts.
- Named styles, style inheritance and custom fonts. Currency symbols (₹ ₦ ₩ ₽ ₺ ₿ …) work out of the box through a bundled
  Noto Sans fallback, and `fallbackFonts` covers other scripts.

### Security

- Safe for templates written by users: no code execution, prototype-pollution guard, SVG sanitising, file access only with
  `allowFiles`, and remote assets limited to public addresses with a 20 MB and 15 s cap.
- Fixed limits: 2,000 pages, 200,000 blocks, 50 megapixels per image, and a cap on `pad` length. See [SECURITY.md](SECURITY.md).
