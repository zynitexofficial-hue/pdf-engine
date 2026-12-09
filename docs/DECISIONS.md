# Architecture decisions

1. **Measurement, layout and rendering are separate.** Components return `Content` and draw only through `DrawOp`s.
   AV6 draws while it paginates, which makes accurate inspection impossible. Here, inspection and output come from the same plan.
2. **Own line breaking.** PDFKit's text wrapper is not used. Lines are computed with PDFKit font metrics and drawn one by one,
   so page splits and inspection match the output exactly.
3. **Style precedence differs from the brief.** The order is engine < theme < _inherited_ < component defaults < named < inline < conditional.
   The brief put component defaults below inherited values; that would make a heading inside a 10pt box render at 10pt. This order matches CSS user-agent behaviour.
4. **Named styles use `styleName`**, not a key inside `style`, so `style` stays a plain list of visual properties.
5. **Strict by default**: unknown keys always fail, and in strict mode warnings (overflow, missing glyphs, font fallback) fail too.
6. **Template fonts are `data:` URLs only.** Filesystem access stays in trusted code (`engine.registerFont`).
7. **Rows don't split.** This is deterministic and simple. Tables will have their own row-level splitting.
8. **Margins don't collapse**, and continuation fragments drop their top margin.
9. **Page-dependent regions** (header/footer/background/overlay) are compiled per page, with at most 4 passes to make `page.total` converge.
10. **Typescript 5.9** (not 7): tsup's declaration build needs the TS 5 JS API.
11. **Zod 4** provides both runtime validation and the draft 2020-12 JSON Schema export.
12. **Barcodes go through bwip-js SVG, then svg-to-pdfkit**, so they are vectors (sharp at any zoom or print DPI). QR codes are drawn by the engine
    from the `qrcode` module matrix as one merged path.
13. **Assets are deduplicated by SHA-256**, so the same image from different sources is embedded once.
14. **Remote assets are deferred.** Layout is synchronous and asset URLs can come from data bindings, so safe fetching needs a
    resolve-then-prefetch step with SSRF protection. Until it exists, remote URLs are refused instead of being half-supported.
15. **Shrink-to-fit**: media components keep their natural width when `width` is auto. Text and containers still fill the width.
16. **AV6** (ISC) was studied for its feature set only. No code was copied, and it is not a dependency.
