# JSON document schema (v1.0)

The machine-readable schema is `schemas/zynpdf-1.0.schema.json` (JSON Schema draft 2020-12), exported as
`@zynitex/pdf-engine/schema.json` and returned by `engine.getSchema()`. Per-component `props` schemas are under
`x-zynpdf-component-props`. Unknown keys are rejected everywhere.

## Root

| Key                                             | Default                            | Notes                                                                                                                                            |
| ----------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion`                                 | required                           | `"1.0"`                                                                                                                                          |
| `metadata`                                      | —                                  | `title, author, subject, keywords[], creator`. Producer is always `ZynPDF (PDFKit)`.                                                             |
| `document.mode`                                 | `"paged"`                          | `"receipt"` requires `pageSize.height: "auto"`                                                                                                   |
| `document.pageSize`                             | `A4` (`RECEIPT80` in receipt mode) | `A0`–`A6`, `Letter`, `Legal`, `Tabloid`, `Receipt58`, `Receipt80` (case-insensitive) or `{ width, height \| "auto" }`                            |
| `document.orientation`                          | `portrait`                         |                                                                                                                                                  |
| `document.unit`                                 | `pt`                               | unit for bare numbers: `pt mm cm in px`                                                                                                          |
| `document.margin`                               | `32` (`3mm` for auto-height)       | `n`, `[v, h]`, `[t, r, b, l]`, `{ top, right, bottom, left }`                                                                                    |
| `document.maxHeight`                            | `14400pt`                          | cap for auto-height pages                                                                                                                        |
| `document.headerGap` / `footerGap`              | `8pt`                              | space between header/footer and body                                                                                                             |
| `document.locale` / `timezone`                  | engine config (`en-US` / `UTC`)    | used by formatters                                                                                                                               |
| `theme`                                         | built-in default                   | registered theme name, or `{ extends?, colors, typography, spacing, tokens }`                                                                    |
| `fonts`                                         | —                                  | `{ Family: { normal, bold?, italic?, boldItalic? } }`. Sources must be **base64 `data:` URLs** (file fonts: `engine.registerFont`).              |
| `assets`                                        | —                                  | `{ name: { type?: "image" \| "svg", source } }`. `source` is a `data:` URL or `asset://engineAsset`. Components refer to them as `asset://name`. |
| `styles`                                        | —                                  | named styles                                                                                                                                     |
| `components`                                    | —                                  | reusable JSON components `{ name: { parameters?, body } }`                                                                                       |
| `variables`                                     | —                                  | available as `{{variables.x}}`                                                                                                                   |
| `background` `header` `body` `footer` `overlay` | `[]`                               | component arrays                                                                                                                                 |

## Component node

```json
{
  "id": "optional-stable-id",
  "type": "text",
  "props": {},
  "layout": {},
  "style": {},
  "styleName": "heading | [\"a\", \"b\"]",
  "conditionalStyles": [{ "when": {}, "style": {} }],
  "pagination": {},
  "when": {},
  "repeat": { "source": "items", "as": "item", "indexAs": "index", "limit": 100, "filter": {}, "empty": {} },
  "children": [],
  "metadata": {}
}
```

Nodes without an `id` get the deterministic id `type@sourcePath` (for example `text@body[2]`). Repeated nodes keep their `id`
and get `instanceId = id#i` (nested repeats: `id#i#j`).

## Bindings

`{{ path | formatter:arg:arg }}` inside any string in `props`, `style` or `layout`.

- Paths: `a.b[0].c`. Own properties only; `__proto__`, `prototype` and `constructor` are rejected.
- A string that is exactly one binding keeps the bound value's type (a number stays a number).
- `\{{` escapes a literal `{{`.
- Literals: `{{ 'text' | upper }}`, `{{ 42 }}`.
- Missing data: the engine `missingValue` setting decides: `"error"` (default), `"empty"`, or `"warn"`. `| default:x` overrides it.
- Scopes: data shadows `variables`. `repeat` adds `as`/`indexAs`, component refs add `params`, and header/footer/background/overlay add `page`.

Formatters: `currency:CODE[:decimals]`, `number[:decimals]`, `percent[:decimals]`, `date[:style]`, `time[:style]`,
`datetime[:dateStyle:timeStyle]`, `upper`, `lower`, `title`, `capitalize`, `trim`, `truncate:n[:suffix]`, `default:x`,
`pad:len[:char]`, `join[:sep]`, `boolean[:yes:no]`. Only registered formatters can run.

## Conditions

`{ field, operator, value }`, `{ and: [] }`, `{ or: [] }`, `{ not: {} }`. Operators: `eq ne gt gte lt lte contains startsWith
endsWith in notIn exists empty notEmpty`. Comparisons never coerce types (`10 > "5"` is false). Hidden nodes take up no space.

## Page variables

Header, footer, background and overlay are compiled once per page with `page.current`, `page.total`, `page.isFirst`,
`page.isLast`, `page.isOdd` and `page.isEven`. To control per-page visibility, use `when` (for example `{ field: "page.isFirst", operator: "eq", value: true }`).
`page.*` is not available in `body`.
