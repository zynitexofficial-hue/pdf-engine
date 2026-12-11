// Run: npx tsx examples/report.ts — cover page, header/page numbers from page 2, a long table with a
// repeating header, an image placeholder, currency symbols and a signature above the footer.
import { renderCustomPdf, type CustomDocDefinition } from "../src/index.js";

const report: CustomDocDefinition = {
  pageSize: "A4",
  margins: { top: 70, right: 40, bottom: 60, left: 40 },
  locale: "en-IN",
  header: {
    showOn: "notFirst",
    blocks: [
      { type: "text", text: "{{company}} — Sales Report {{year}}", fontSize: 9, color: "#64748b" },
      { type: "line", lineWidth: 0.5, color: "#cbd5e1", marginTop: 4 },
    ],
  },
  footer: {
    showOn: "notFirst",
    blocks: [{ type: "text", text: "Confidential", fontSize: 8, color: "#94a3b8" }],
  },
  pagination: { numberFrom: 2, position: "bottom-right", fontSize: 8, color: "#64748b" },
  watermark: { text: "DRAFT", showOn: "first" },
  content: [
    { type: "image", src: "{{logo}}", width: 160, height: 120, align: "center", marginTop: 120 },
    { type: "text", text: "{{company}}", fontSize: 28, bold: true, align: "center", marginTop: 30 },
    { type: "text", text: "Sales Report {{year}}", fontSize: 16, align: "center", color: "#475569" },
    { type: "pageBreak" },
    { type: "text", text: "Orders", fontSize: 14, bold: true, marginBottom: 8 },
    {
      type: "table",
      widths: [40, "*", 90, 90],
      headerRows: 1,
      repeatHeader: true,
      defaultCell: { fontSize: 9 },
      layout: {
        border: "horizontal",
        hLineColor: "#e2e8f0",
        zebraColor: "#f8fafc",
        rowStyles: { 0: { fillColor: "#1e293b", color: "white", bold: true } },
      },
      body: [
        ["#", "Customer", { text: "Region", align: "center" }, { text: "Amount", align: "right" }],
        {
          isIterable: true,
          iterableKey: "orders",
          content: [
            "{{$number}}",
            "{{customer}}",
            { text: "{{region}}", align: "center" },
            { text: "{{amount | currency:INR}}", align: "right" },
          ],
        },
      ],
    },
    {
      type: "text",
      text: "Total: {{total | currency:INR}}   (~ {{totalUsd | currency:USD}} · {{totalNgn | currency:NGN}})",
      bold: true,
      align: "right",
      marginTop: 8,
    },
    {
      type: "signature",
      signatories: [
        { name: "Priya Nair", title: "Head of Sales", date: "{{signedOn | date:long}}" },
        { name: "R. Mehta", title: "Chief Financial Officer" },
      ],
    },
  ],
};

const regions = ["North", "South", "East", "West"];
const orders = Array.from({ length: 70 }, (_, i) => ({
  customer: `Customer ${String(i + 1).padStart(3, "0")} Pvt. Ltd.`,
  region: regions[i % 4],
  amount: 12000 + ((i * 7919) % 90000),
}));
const total = orders.reduce((a, o) => a + o.amount, 0);

await renderCustomPdf(
  report,
  {
    company: "Fixuji Technologies",
    year: 2026,
    logo: "https://does-not-exist.invalid/logo.png", // fails on purpose: shows the placeholder
    orders,
    total,
    totalUsd: total / 84,
    totalNgn: total * 18,
    signedOn: "2026-12-11",
  },
  { outputPath: "examples/output/report.pdf", onWarning: (m) => console.warn("warning:", m) },
);
console.log("wrote examples/output/report.pdf");
