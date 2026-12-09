# Implementation plan & progress

| Phase                                                                                                         | Status                                                                                              |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 0 Research & architecture                                                                                     | ✅ docs in `docs/`                                                                                  |
| 1 Core foundation (schema, config, PDFKit, text, basic graphics, outputs, tests)                              | ✅                                                                                                  |
| 2 Layout engine (units, box model, styles, stack/row, absolute, flow, pagination, render plan)                | ✅ (grid deferred to 6)                                                                             |
| 3 Business components                                                                                         | 🟡 image ✅ SVG ✅ QR ✅ barcode ✅ headers/footers ✅. Table, lists, key-value, signature are next |
| 4 Dynamic templates (bindings, conditions, repeat, formatters, reusable components, themes, templates)        | ✅ (done early; the compiler needed it)                                                             |
| 5 Production (receipts ✅, inspection ✅, debug ✅ partial, limits ✅, streaming ✅, asset security, caching) | 🟡                                                                                                  |
| 6 Advanced rendering (grid, charts, bookmarks, fonts/i18n shaping, more components)                           | ⏳                                                                                                  |
| 7 Validation & release (visual regression, security suite, benchmarks, templates, VitePress docs)             | ⏳                                                                                                  |
| 8 Ecosystem                                                                                                   | later                                                                                               |

Next order: table engine → lists/kv/signature → remote assets with SSRF protection → Unicode fonts & Indic/Arabic test matrix.
