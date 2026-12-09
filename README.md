# ZynPDF — Zynitex PDF Engine

Declarative, JSON-driven PDF generation for Node.js ≥ 22. Built on PDFKit, with no browser and no external services.

> **0.1.0 pre-release.** Core pipeline, layout, pagination, data binding, images, SVG, QR codes and barcodes are done. Tables and charts are next.
> See [docs/ROADMAP.md](docs/ROADMAP.md).

```bash
npm install @zynitex/pdf-engine
```

```ts
import { createEngine } from "@zynitex/pdf-engine";

const engine = createEngine({ locale: "en-IN", timezone: "Asia/Kolkata" });
const result = await engine.generate({
  template: {
    schemaVersion: "1.0",
    document: { pageSize: "A4", margin: "15mm" },
    footer: [
      {
        type: "text",
        props: { value: "Page {{page.current}} of {{page.total}}" },
        style: { textAlign: "center", fontSize: 8 },
      },
    ],
    body: [
      { type: "heading", props: { value: "Invoice #{{invoice.number}}" } },
      {
        type: "text",
        repeat: { source: "items", as: "item" },
        props: { value: "{{item.name}} — {{item.amount | number:2}}" },
      },
    ],
  },
  data: { invoice: { number: "INV-001" }, items: [{ name: "Tea", amount: 40 }] },
});
await result.save("invoice.pdf");
```

**In a web server**, run generation off the main thread. Layout is synchronous CPU work (a 1,000-row report takes a few
hundred ms), and while it runs Node can't answer other requests. A worker keeps the server responsive:

```ts
// pdf-worker.mjs — one engine per worker, reused for every job
import { parentPort } from "node:worker_threads";
import { createEngine } from "@zynitex/pdf-engine";
const engine = createEngine();
parentPort.on("message", async ({ id, template, data }) => {
  try {
    const pdf = await engine.generate({ template, data });
    parentPort.postMessage({ id, bytes: pdf.toUint8Array() }); // copied; don't transfer a pooled Buffer
  } catch (e) {
    parentPort.postMessage({ id, error: e.toJSON?.() ?? String(e) });
  }
});
```

Use a pool (for example [piscina](https://github.com/piscinajs/piscina)) with one worker per CPU core.

Docs: [Architecture](docs/ARCHITECTURE.md) · [JSON schema](docs/JSON_SCHEMA.md) · [Components](docs/COMPONENT_SPECIFICATION.md) ·
[Layout](docs/LAYOUT_ENGINE.md) · [Pagination](docs/PAGINATION_ENGINE.md) · [API](docs/PUBLIC_API.md) · [Security](SECURITY.md) ·
[Decisions](docs/DECISIONS.md)

**Known limits (0.1):** the standard PDF fonts only cover WinAnsi (`₹` needs a registered Unicode font, and complex-script shaping isn't verified yet),
rows don't split across pages, there are no tables yet, and remote image URLs are refused (pass bytes to `engine.registerAsset`).
