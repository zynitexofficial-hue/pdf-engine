# Architecture

ZynPDF turns a JSON template plus data into a PDF in a fixed set of steps. PDFKit is used only in the last step.

```
template + data
  │ 1  schema/document.ts        Zod validation of the root, nodes, styles and layout
  │ 2  engine.validateRoot       schemaVersion check (only "1.0" exists; migrateTemplate is the hook)
  │ 3  compiler/compile.ts       when → repeat → component refs → bindings → props validation
  │ 4  styles/resolve.ts         theme tokens, named/inline/conditional styles, inheritance
  │ 5  units/                    every length becomes points
  │ 6  fonts/fonts.ts            per-document FontContext: real metrics, glyph coverage
  │ 7  components/*.layout()     measure → Content { height, paint, split }
  │ 8  layout/box.ts             box model (margin, border, padding, width/height constraints) → Block
  │ 9  layout/paginate.ts        page placement, splitting, header/footer reservation, multi-pass totals
  │10  layout/plan.ts            RenderPlan: pages → ordered DrawOps + inspection Regions
  │11  renderer/pdfkit.ts        executes DrawOps with PDFKit
  ▼12  engine/result.ts          Buffer / Uint8Array / base64 / stream / file + metadata
```

## Key contracts

- **CompiledNode**: data already bound, conditions and repeats already applied, style fully resolved. It holds no PDF state.
- **Content** (from `ComponentDefinition.layout`): `height`, `paint(painter, x, y)` and an optional `split(avail)`.
  Measuring, laying out and drawing are separate: `layout` measures, `paint` emits renderer-independent `DrawOp`s,
  and only the renderer touches PDFKit. Custom components therefore never get a PDFKit handle.
- **Block** (from `layoutBox`): the Content wrapped in the box model, plus pagination flags. The paginator works only with Blocks.
- **RenderPlan**: what the renderer draws and what `inspect()` reports both come from this one plan, so inspection matches the output by construction.

## Isolation

Each `Engine` owns its registries (components, formatters, themes, templates, fonts), copied from the built-ins.
Each `generate()` call builds its own `Diagnostics`, `FontContext` (with a PDFKit document used only for measuring) and node counter.
There is no module-level mutable state. Templates and data are only read, never mutated (this is tested).

## Coordinates

Points, with the origin at the top-left of the page and y increasing downward. Text ops carry the alphabetic baseline.
Inspection rounds values to 0.01pt.

## Layers

Ops are sorted by layer (`background` < `content` < `overlay`), then `zIndex`, then document order.
Header, footer and body share the `content` layer.
