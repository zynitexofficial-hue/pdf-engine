# Testing strategy

`pnpm test` (Vitest):

- `tests/unit`: units, path safety, bindings (typed values, escapes, missing-value policies), formatters, conditions.
- `tests/integration`: real PDFs parsed back with PDF.js. Covers page count and size, extracted text, metadata, every output form,
  streaming, 1,000-row pagination (each row appears exactly once, in order, never overlapping the footer), `Page x of y`,
  widow/orphan splits, `keepWithNext`, page breaks, absolute and hybrid layout, row width allocation, receipt height,
  conditions, repeats, empty states, reusable components, styles, themes, unique instance ids, template/data immutability,
  concurrent generation, and errors with JSON paths, limits, prototype access, missing glyphs, overflow and cancellation.
- `tests/integration/media.test.ts`: image sizing and aspect ratio, image deduplication, refused remote/file/unknown/wrong-format
  sources, size limits, SVG sizing, 7 malicious SVG patterns, QR sizing, barcode validation for each symbology, module sizing, top-level alignSelf.
- Scannability (manual): `python scripts/decode-codes.py file.pdf` renders with pdfium and decodes with zxing-cpp. The showcase decodes
  all 13 QR/1D/2D codes (11 in the main PDF, 2 on the receipt) with exact data.
- Distribution: the `npm pack` tarball is installed into a fresh project and checked with ESM import, CJS require and the TypeScript types.

Manual visual check: `python scripts/render-png.py file.pdf outdir` (needs `pypdfium2`).

Planned: pixel-diff visual regression against approved PNGs (pinned pdfium), automated decode tests in CI, and SSRF tests when remote assets land.
