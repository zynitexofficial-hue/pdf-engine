# Public API

```ts
import { createPDF, createEngine, findRegions, regionsAt, ZynPDFError } from "@zynitex/pdf-engine";

const r = await createPDF(template, { data, strict: true });           // one-shot

const engine = createEngine({
  strict: true,               // warnings throw (default true)
  locale: "en-IN", timezone: "Asia/Kolkata",
  missingValue: "error",      // "error" | "empty" | "warn"
  compress: true,
  limits: { maxDepth: 64, maxNodes: 100_000, maxRepeat: 20_000, maxPages: 2_000, maxOutputBytes: 200 MiB, timeoutMs: 60_000,
            maxAssets: 200, maxAssetBytes: 20 MiB, maxImagePixels: 40_000_000 },
});
```

| Method                                                                       | Returns                           | Notes                                                                                               |
| ---------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `generate({ template, data?, options? })`                                    | `Promise<GenerateResult>`         | `options`: `signal`, `includeLayout`, `debug: { showBoundaries, showMargins, showComponentIds }`    |
| `generateStream(input)`                                                      | `{ stream, pageCount, warnings }` | layout is done up front, then the PDF bytes stream as they are produced                             |
| `layout(input)`                                                              | `RenderPlan & { warnings }`       | no PDF is produced                                                                                  |
| `inspect(input)`                                                             | `Inspection`                      | pages → regions (`id`, `instanceId`, `sourcePath`, box, `contentBox`, layer, `zIndex`, fragment)    |
| `validate(template, data?)`                                                  | `{ valid, errors, warnings }`     | runs the full compile and layout; never throws `ZynPDFError`                                        |
| `compile(template, data?)`                                                   | `CompiledNode[]`                  | the compiled body, for debugging                                                                    |
| `registerFont(name, { normal, bold?, italic?, boldItalic? })`                | `this`                            | path, Buffer, Uint8Array or `data:` URL                                                             |
| `registerAsset(name, source)`                                                | `this`                            | PNG/JPEG/SVG from a path, bytes, `data:` URL or SVG markup; validated and sanitised when registered |
| `registerTheme(name, theme)` / `registerTemplate(name, template)`            | `this`                            | templates are validated when registered                                                             |
| `registerComponent(def \| { type, template })`                               | `this`                            | code component, or a JSON component                                                                 |
| `registerFormatter(name, fn)`                                                | `this`                            | `(value, args, { locale, timezone }) => unknown`                                                    |
| `getSchema()` / `getSupportedSchemaVersions()` / `migrateTemplate(t, "1.0")` |                                   |                                                                                                     |
| `dispose()`                                                                  | `void`                            | clears the registries; later calls throw                                                            |

`GenerateResult`: `pageCount`, `size`, `durationMs`, `schemaVersion`, `warnings`, `layout?`, `toBuffer()`, `toUint8Array()`,
`toBase64()`, `toStream()` (a stream over bytes already generated), `save(path)`.

Lookup helpers: `findRegions(inspection, idOrInstanceId)` and `regionsAt(inspection, page, x, y)` (topmost first).

Errors: every failure is a `ZynPDFError` with `code`, `message`, `path` (JSON path), `componentId` and `issues[]`.
Codes: `SCHEMA_VALIDATION UNSUPPORTED_SCHEMA_VERSION UNKNOWN_COMPONENT INVALID_COMPONENT_PROPERTY TEMPLATE_BINDING
MISSING_DATA INVALID_CONDITION CIRCULAR_REFERENCE LAYOUT_ERROR PAGINATION_ERROR CONTENT_OVERFLOW FONT_ERROR MISSING_GLYPH
ASSET_ERROR SECURITY_VIOLATION RENDER_ERROR OUTPUT_ERROR RESOURCE_LIMIT_EXCEEDED CANCELLED UNKNOWN_TEMPLATE UNKNOWN_FORMATTER`.

Not yet available: `registerRenderer`, `clearCache` (these are added together with the features they serve).
