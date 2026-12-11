// Run: npx tsx examples/receipt.ts — 80 mm thermal receipt with auto height, repeat, showIf, QR and barcode.
import {
  currency,
  datetime,
  field,
  mm,
  number,
  renderCustomPdf,
  type CustomDocDefinition,
} from "../src/index.js";

const receipt: CustomDocDefinition = {
  pageSize: { width: mm(80), height: "auto" },
  margins: { top: 10, right: 8, bottom: 10, left: 8 },
  defaultStyle: { font: "Courier", fontSize: 8 },
  styles: { center: { align: "center" }, total: { bold: true, fontSize: 10 } },
  content: [
    { type: "text", text: field("shop"), style: ["center", "total"] },
    { type: "text", text: datetime("date", "short"), style: "center", marginBottom: 6 },
    { type: "line", dash: [2, 2], lineWidth: 0.5 },
    {
      type: "repeat",
      iterableKey: "items",
      blocks: [
        {
          type: "columns",
          widths: ["*", 50],
          marginTop: 3,
          columns: [
            [{ type: "text", text: "{{$number}}. {{name}} x{{qty}}" }],
            [{ type: "text", text: number("total", 2), align: "right" }],
          ],
        },
      ],
    },
    { type: "line", dash: [2, 2], lineWidth: 0.5, marginTop: 4 },
    { type: "text", text: "Discount applied: {{discount}}%", showIf: "discount > 0", marginTop: 3 },
    {
      type: "columns",
      widths: ["*", 80],
      marginTop: 3,
      style: "total",
      columns: [
        [{ type: "text", text: "TOTAL" }],
        [{ type: "text", text: currency("grand", "EUR", 2), align: "right" }],
      ],
    },
    { type: "qr", value: field("url"), size: 70, align: "center", marginTop: 10 },
    { type: "barcode", value: field("invoice"), height: 30, width: 150, align: "center", marginTop: 8 },
    { type: "text", text: "Thank you!", style: "center", marginTop: 6, italic: true },
  ],
};

await renderCustomPdf(
  receipt,
  {
    shop: "CORNER CAFE",
    date: "2026-12-11T09:41:00Z",
    items: [
      { name: "Espresso", qty: 2, total: 5 },
      { name: "Croissant", qty: 1, total: 3.2 },
      { name: "Orange juice, freshly squeezed", qty: 1, total: 4.5 },
    ],
    discount: 10,
    grand: 11.43,
    url: "https://example.com/r/INV-20261211-001",
    invoice: "INV20261211001",
  },
  "examples/output/receipt.pdf",
);
console.log("wrote examples/output/receipt.pdf");
