# Changelog

## 0.1.0 — unreleased

- Initial pre-release: schema v1.0, compiler (bindings, formatters, conditions, repeat, reusable components), themes and styles,
  box-model layout, flow/absolute/hybrid positioning, pagination with header/footer page totals, receipt mode, render plan,
  inspection, PDFKit renderer, buffer/stream/file outputs, resource limits and cancellation.
- Media: `image` (PNG/JPEG; contain/cover/stretch, rounded corners, opacity), sanitised `svg`, vector `qrcode`, vector `barcode`
  (10 symbologies), asset registry with `asset://` references, SHA-256 deduplication and size limits.
- Fixed (review): very long words no longer freeze layout (8k chars: 97s → 45ms); `href` on text/heading/paragraph is
  limited to http(s)/mailto/tel; the default margin is 32pt whatever `document.unit` is; layout/style values filled
  from data are validated; `missingValue: "empty"` works through formatters; duplicate warnings are reported once;
  per-page header/footer nodes no longer count against `maxNodes`; registered fonts are parsed once per engine.
- Fixed: theme tokens in component props (for example `fill: "$colors.primary"`); box-level `overflow: "clip"` now warns; top-level `alignSelf`.
