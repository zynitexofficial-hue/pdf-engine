// Run: npx tsx examples/payslip.ts
import { readFileSync } from "node:fs";
import { renderCustomPdf, type CustomDocDefinition } from "../src/index.js";

const cell = { fontSize: 8, paddingTop: 4, paddingBottom: 4, paddingLeft: 6, paddingRight: 6 };
const summaryRow = (label: string, value: string) => ({
  isIterable: false,
  iterableKey: "",
  content: [
    { text: label, bold: true, fillColor: "#f3f3f3", paddingTop: 10, paddingBottom: 7, paddingLeft: 10 },
    {
      text: value,
      bold: true,
      align: "right" as const,
      fillColor: "#fafafa",
      paddingTop: 10,
      paddingBottom: 7,
      paddingRight: 10,
    },
  ],
});
const transactions = (key: string) => ({
  type: "table" as const,
  widths: ["*", 90] as ["*", number],
  headerRows: 1,
  lineGap: 1,
  marginBottom: 14,
  defaultCell: cell,
  layout: {
    border: "all" as const,
    hLineColor: "#cbd5e1",
    vLineColor: "#cbd5e1",
    rowStyles: { 0: { fillColor: "#e2e8f0", bold: true } },
  },
  body: [
    ["Transaction", { text: "Amount", align: "right" as const }],
    {
      isIterable: true,
      iterableKey: key,
      content: ["{{transactionType}}", { text: "{{transactionAmount | number:2}}", align: "right" as const }],
    },
  ],
});

export const fixujiPayslip: CustomDocDefinition = {
  pageSize: "A4",
  pageOrientation: "portrait",
  margins: { top: 120, right: 36, bottom: 40, left: 36 },
  locale: "en-IN",
  watermark: { image: { src: "{{commonBasicDetails.logo}}", width: 260, opacity: 0.06 } },
  header: {
    marginTop: 20,
    marginLeft: 30,
    marginRight: 30,
    blocks: [
      {
        type: "columns",
        mode: "spaceBetween",
        widths: [100, "*"],
        columns: [
          [
            {
              type: "image",
              src: "{{commonBasicDetails.logo}}",
              width: 75,
              height: 60,
              align: "left",
              marginLeft: 10,
            },
          ],
          [
            {
              type: "text",
              text: "{{commonBasicDetails.companyName}}",
              align: "right",
              bold: true,
              fontSize: 16,
              lineGap: 2,
            },
            {
              type: "text",
              text: "Reg. No.: {{commonBasicDetails.regNo}}",
              fontSize: 12,
              lineGap: 2,
              align: "right",
              bold: true,
            },
            {
              type: "text",
              text: "{{commonBasicDetails.addressLine1}}, {{commonBasicDetails.addressLine2}}",
              fontSize: 9,
              lineGap: 2,
              align: "right",
            },
            {
              type: "text",
              text: "Email: {{commonBasicDetails.companyEmail}} | Phone: {{commonBasicDetails.companyPhone}}",
              fontSize: 9,
              lineGap: 2,
              align: "right",
            },
          ],
        ],
      },
      { type: "line", lineWidth: 1, color: "#000000", marginTop: 15 },
    ],
  },
  content: [
    { type: "text", text: "{{title}}", bold: true, fontSize: 16, align: "center" },
    {
      type: "keyValueGrid",
      marginTop: 20,
      marginBottom: 20,
      columnWidths: ["*", "*"],
      columnGap: 24,
      keyWidth: 130,
      separator: "",
      rowGap: 6,
      keyTextStyle: { bold: true, fontSize: 9 },
      valueTextStyle: { fontSize: 9 },
      columns: [
        [
          { key: "Payroll Ref No.", value: "{{refNo}}" },
          { key: "Employee Name", value: "{{employee.name}}" },
          { key: "Employee Code", value: "{{employee.employeeCode}}" },
          { key: "Joining Date", value: "{{joiningDate | date:medium}}" },
          { key: "Shift", value: "{{shiftName}}" },
        ],
        [
          { key: "Payslip Period", value: "{{fromDate}} to {{toDate}}" },
          { key: "Basic Salary", value: "{{basicSalary | currency:INR}}" },
          { key: "Working Days", value: "{{workingDays}}" },
          { key: "Holiday Days", value: "{{holidayDays}}" },
          { key: "Gross Earnings", value: "{{grossEarnings | currency:INR}}" },
        ],
      ],
    },
    {
      type: "text",
      text: "Earnings & Deductions ({{fromDate}} to {{toDate}})",
      bold: true,
      fontSize: 12,
      align: "center",
      color: "white",
      backgroundColor: "#e21515",
      paddingTop: 4,
      paddingBottom: 3,
    },
    {
      type: "text",
      text: "Earnings",
      bold: true,
      fontSize: 11,
      color: "#0f172a",
      marginTop: 8,
      marginBottom: 5,
    },
    transactions("earnings"),
    {
      type: "text",
      text: "Deductions",
      bold: true,
      fontSize: 11,
      color: "#0f172a",
      marginTop: 8,
      marginBottom: 5,
    },
    transactions("deductions"),
    { type: "text", text: "Summary of Net Pay", bold: true, fontSize: 13, align: "center", color: "#222" },
    {
      type: "table",
      widths: [160, "*"],
      layout: { border: "all", hLineColor: "#000000", vLineColor: "#000000" },
      marginTop: 8,
      marginBottom: 14,
      body: [
        summaryRow("Gross Pay", "{{grossPay | currency:INR}}"),
        summaryRow("Gross Earnings", "{{grossEarnings | currency:INR}}"),
        summaryRow("Total Deductions", "{{totalDeduction | currency:INR}}"),
        summaryRow("Net Salary", "{{netPay | currency:INR}}"),
        summaryRow("Amount in Words", "{{inWords}}"),
      ],
    },
    {
      type: "text",
      text: "This is a computer generated payslip.",
      marginBottom: 10,
      fontSize: 8,
      align: "center",
      color: "#444444",
    },
    {
      type: "signature",
      signatories: [
        { name: "{{commonBasicDetails.companyName}}", title: "Authorised Signatory" },
        { name: "{{employee.name}}", title: "Employee", date: "Date: {{toDate}}" },
      ],
    },
  ],
  footer: {
    marginLeft: 30,
    marginRight: 30,
    blocks: [
      { type: "line", lineWidth: 1, color: "#000000", marginBottom: 7 },
      {
        type: "columns",
        columns: [
          [
            {
              type: "text",
              text: "{{commonBasicDetails.footerMessage}} || {{commonBasicDetails.footerEmail}}",
              fontSize: 9,
            },
          ],
          [{ type: "text", text: "Page {{$page}} of {{$pages}}", fontSize: 9, align: "right" }],
        ],
      },
    ],
  },
};

export const payslipData = {
  title: "Payslip — March 2026",
  commonBasicDetails: {
    logo:
      "data:image/png;base64," +
      readFileSync(new URL("../tests/fixtures/badge.png", import.meta.url)).toString("base64"),
    companyName: "Fixuji Technologies Pvt. Ltd.",
    regNo: "U72900KA2019PTC123456",
    addressLine1: "4th Floor, Prestige Tower",
    addressLine2: "MG Road, Bengaluru 560001",
    companyEmail: "hr@fixuji.example",
    companyPhone: "+91 80 4000 0000",
    footerMessage: "Fixuji Technologies — confidential",
    footerEmail: "payroll@fixuji.example",
  },
  refNo: "PR-2026-03-0042",
  employee: { name: "Asha Verma", employeeCode: "FX-0193" },
  joiningDate: "2021-07-12",
  shiftName: "General (9:30–18:30)",
  fromDate: "01 Mar 2026",
  toDate: "31 Mar 2026",
  basicSalary: 45000,
  workingDays: 22,
  holidayDays: 9,
  grossEarnings: 62500,
  grossPay: 62500,
  totalDeduction: 7350,
  netPay: 55150,
  inWords: "Fifty-five thousand one hundred fifty rupees only",
  earnings: [
    { transactionType: "Basic", transactionAmount: 45000 },
    { transactionType: "House Rent Allowance", transactionAmount: 12000 },
    { transactionType: "Special Allowance", transactionAmount: 5500 },
  ],
  deductions: [
    { transactionType: "Provident Fund", transactionAmount: 5400 },
    { transactionType: "Professional Tax", transactionAmount: 200 },
    { transactionType: "Income Tax (TDS)", transactionAmount: 1750 },
  ],
};

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/").replace(/^(?=[A-Za-z]:)/, "/")}`) {
  await renderCustomPdf(fixujiPayslip, payslipData, "examples/output/payslip.pdf");
  console.log("wrote examples/output/payslip.pdf");
}
