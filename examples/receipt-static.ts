// Run: npx tsx examples/receipt-static.ts — the same receipt as receipt.ts, with every value written into the
// template and no data object. Text without {{…}} is printed as is, so no data is needed.
import { mm, renderCustomPdf, type CustomDocDefinition } from "../src/index.js";

/** One item row: the "repeat" block in receipt.ts needs a data array, so each row is written out instead. */
const item = (label: string, amount: string): CustomDocDefinition["content"][number] => ({
  type: "columns",
  widths: ["*", 50],
  marginTop: 3,
  columns: [[{ type: "text", text: label }], [{ type: "text", text: amount, align: "right" }]],
});

const receipt: CustomDocDefinition = {
  pageSize: { width: mm(80), height: "auto" },
  margins: { top: 10, right: 8, bottom: 10, left: 8 },
  defaultStyle: { font: "Courier", fontSize: 8 },
  styles: { center: { align: "center" }, total: { bold: true, fontSize: 10 } },
  content: [
    { type: "text", text: "CORNER CAFE", style: ["center", "total"] },
    { type: "text", text: "12/11/26, 9:41 AM", style: "center", marginBottom: 6 },
    { type: "line", dash: [2, 2], lineWidth: 0.5 },
    item("1. Espresso x2", "5.00"),
    item("2. Croissant x1", "3.20"),
    item("3. Orange juice, freshly squeezed x1", "4.50"),
    { type: "line", dash: [2, 2], lineWidth: 0.5, marginTop: 4 },
    { type: "text", text: "Discount applied: 10%", marginTop: 3 },
    {
      type: "columns",
      widths: ["*", 80],
      marginTop: 3,
      style: "total",
      columns: [[{ type: "text", text: "TOTAL" }], [{ type: "text", text: "€11.43", align: "right" }]],
    },
    { type: "qr", value: "https://example.com/r/INV-20261211-001", size: 70, align: "center", marginTop: 10 },
    { type: "barcode", value: "INV20261211001", height: 30, width: 150, align: "center", marginTop: 8 },
    { type: "text", text: "Thank you!", style: "center", marginTop: 6, italic: true },
  ],
};

await renderCustomPdf(receipt, {}, "examples/output/receipt-static.pdf");
console.log("wrote examples/output/receipt-static.pdf");
