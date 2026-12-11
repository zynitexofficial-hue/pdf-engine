import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderCustomPdf, type CustomDocDefinition } from "../src/index.js";
import { fill, test as cond } from "../src/template.js";
import { fixujiPayslip, payslipData } from "../examples/payslip.js";
import { parsePdf } from "./helpers/pdf.js";

const fmt = { locale: "en-US", timezone: "UTC" };
const text = (t: string) => ({ type: "text" as const, text: t });

describe("templates", () => {
  it("fills placeholders, formatters and loop scopes", () => {
    const data = { a: { b: 1234.5 }, name: "x" };
    expect(fill("{{a.b | number:2}} {{name | upper}} {{missing}}!", [data], fmt)).toBe("1,234.50 X !");
    expect(fill("{{name}} {{$number}}", [data, { $number: 2 }, { name: "item" }], fmt)).toBe("item 2");
    expect(() => fill("{{__proto__.x}}", [data], fmt)).toThrow(/Forbidden/);
    expect(() => fill("{{a | nope}}", [data], fmt)).toThrow(/Unknown formatter/);
  });

  it("evaluates showIf", () => {
    const s = [{ n: 5, s: "paid", empty: [], ok: true }];
    expect(cond("ok", s)).toBe(true);
    expect(cond("!ok", s)).toBe(false);
    expect(cond("!empty", s)).toBe(true);
    expect(cond("n > 3", s)).toBe(true);
    expect(cond("n <= 3", s)).toBe(false);
    expect(cond("s == 'paid'", s)).toBe(true);
    expect(cond("s != paid", s)).toBe(false);
  });
});

describe("renderCustomPdf", () => {
  it("renders the payslip", async () => {
    const pdf = await parsePdf(await renderCustomPdf(fixujiPayslip, payslipData));
    expect(pdf.pages).toHaveLength(1);
    const t = pdf.pages[0]!.text;
    for (const s of [
      "Fixuji Technologies Pvt. Ltd.",
      "Asha Verma",
      "House Rent Allowance",
      "55,150.00",
      "Page 1 of 1",
    ])
      expect(t).toContain(s);
  });

  it("splits long tables across pages and repeats the header row", async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ n: i }));
    const def: CustomDocDefinition = {
      content: [
        {
          type: "table",
          widths: ["*"],
          headerRows: 1,
          body: [["HEAD"], { isIterable: true, iterableKey: "rows", content: ["row {{n}}"] }],
        },
      ],
      footer: { blocks: [text("Page {{$page}} of {{$pages}}")] },
      watermark: { text: "DRAFT" },
    };
    const pdf = await parsePdf(await renderCustomPdf(def, { rows }));
    expect(pdf.pages.length).toBeGreaterThan(1);
    for (const [i, p] of pdf.pages.entries()) {
      expect(p.items.filter((it) => it.str === "HEAD")).toHaveLength(1);
      expect(p.text).toContain(`Page ${i + 1} of ${pdf.pages.length}`);
      expect(p.text).toContain("DRAFT");
    }
    const all = pdf.pages.map((p) => p.text).join("\n");
    expect(all).toContain("row 0");
    expect(all).toContain("row 119");
  });

  it("splits long paragraphs and honours page breaks", async () => {
    const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const pdf = await parsePdf(
      await renderCustomPdf({ pageSize: "A6", content: [text(long), { type: "pageBreak" }, text("last")] }),
    );
    expect(pdf.pages.length).toBeGreaterThan(2);
    expect(pdf.pages.at(-1)!.text).toBe("last");
  });

  it("makes auto-height pages as tall as their content", async () => {
    const pdf = await parsePdf(
      await renderCustomPdf({
        pageSize: { width: 226, height: "auto" },
        content: [text("one"), text("two")],
      }),
    );
    expect(pdf.pages).toHaveLength(1);
    expect(pdf.pages[0]!.height).toBeLessThan(150);
    expect(pdf.pages[0]!.text).toBe("one\ntwo");
  });

  it("rejects invalid definitions with a readable message", async () => {
    const bad = { content: [{ type: "text", txt: "x" }] } as unknown as CustomDocDefinition;
    await expect(renderCustomPdf(bad)).rejects.toThrow(/Invalid document definition[\s\S]*content/);
  });

  it("refuses file paths and private URLs unless allowed", async () => {
    const img = (src: string): CustomDocDefinition => ({
      content: [{ type: "image", src, placeholder: false }],
    });
    await expect(renderCustomPdf(img("tests/fixtures/badge.png"))).rejects.toThrow(/allowFiles/);
    await expect(renderCustomPdf(img("http://127.0.0.1/x.png"))).rejects.toThrow(/private address/);
    await expect(
      renderCustomPdf(img("tests/fixtures/badge.png"), {}, { allowFiles: true }),
    ).resolves.toBeInstanceOf(Buffer);
    await expect(
      renderCustomPdf({ content: [{ type: "svg", svg: "<svg><script/></svg>" }] }),
    ).rejects.toThrow(/Unsafe SVG/);
  });

  it("draws a placeholder for missing or broken images and warns", async () => {
    const warnings: string[] = [];
    const pdf = await renderCustomPdf(
      {
        content: [
          { type: "image", src: "{{nope}}" },
          { type: "image", src: "data:image/png;base64,AAAA", width: 50 },
        ],
      },
      {},
      { onWarning: (m) => warnings.push(m) },
    );
    expect(pdf).toBeInstanceOf(Buffer);
    expect(warnings).toHaveLength(2);
  });

  it("draws currency symbols the built-in fonts lack", async () => {
    const pdf = await parsePdf(
      await renderCustomPdf(
        { locale: "en-IN", content: [text("{{n | currency:INR}} ₦ ₩ ₽ ₺ ₿ € £")] },
        { n: 45000 },
      ),
    );
    // Text extraction splits font runs; compare without whitespace.
    expect(pdf.pages[0]!.text.replace(/\s+/g, "")).toBe("₹45,000.00₦₩₽₺₿€£");
  });

  it("draws image watermarks with text, and skips a broken one with a warning", async () => {
    const badge = "data:image/png;base64," + readFileSync("tests/fixtures/badge.png").toString("base64");
    const pdf = await renderCustomPdf(
      {
        watermark: { text: "COPY", image: { src: "{{logo}}", width: 200, opacity: 0.1 } },
        content: [text("body")],
      },
      { logo: badge },
    );
    expect(pdf.toString("latin1")).toMatch(/\/Subtype \/Image/);
    expect((await parsePdf(pdf)).pages[0]!.text).toContain("COPY");
    const warnings: string[] = [];
    await renderCustomPdf(
      { watermark: { image: { src: "data:image/png;base64,AAAA" } }, content: [text("x")] },
      {},
      { onWarning: (m) => warnings.push(m) },
    );
    expect(warnings).toEqual([expect.stringMatching(/^watermark:/)]);
  });

  it("warns about characters no font can draw", async () => {
    const warnings: string[] = [];
    await renderCustomPdf({ content: [text("a ≈ b")] }, {}, { onWarning: (m) => warnings.push(m) });
    expect(warnings).toEqual([expect.stringContaining('"≈"')]);
  });

  it("controls header, footer and page numbers per page", async () => {
    const def: CustomDocDefinition = {
      header: { showOn: "notFirst", blocks: [text("HEADER")] },
      footer: { toPage: -2, blocks: [text("FOOTER")] },
      pagination: { numberFrom: 2, position: "bottom-right" },
      content: [text("cover"), { type: "pageBreak" }, text("one"), { type: "pageBreak" }, text("two")],
    };
    const pages = (await parsePdf(await renderCustomPdf(def))).pages.map((p) => p.text);
    expect(pages).toHaveLength(3);
    expect(pages[0]).not.toMatch(/HEADER|Page/);
    expect(pages[0]).toContain("FOOTER");
    expect(pages[1]).toContain("HEADER");
    expect(pages[1]).toContain("Page 1 of 2");
    expect(pages[1]).toContain("FOOTER");
    expect(pages[2]).toContain("Page 2 of 2");
    expect(pages[2]).not.toContain("FOOTER");
  });

  it("repeats table headers only when asked", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ n: i }));
    const table = (repeatHeader: boolean): CustomDocDefinition => ({
      content: [
        {
          type: "table",
          widths: ["*"],
          headerRows: 1,
          repeatHeader,
          body: [["HEAD"], { isIterable: true, iterableKey: "rows", content: ["row {{n}}"] }],
        },
      ],
    });
    const count = async (r: boolean) =>
      (await parsePdf(await renderCustomPdf(table(r), { rows }))).pages.map(
        (p) => p.items.filter((it) => it.str === "HEAD").length,
      );
    const repeated = await count(true);
    expect(repeated.length).toBeGreaterThan(1);
    expect(repeated.every((n) => n === 1)).toBe(true);
    expect(await count(false)).toEqual([1, ...repeated.slice(1).map(() => 0)]);
  });

  it("pins signatures to the bottom of the page above the footer", async () => {
    const pdf = await parsePdf(
      await renderCustomPdf(
        {
          margins: { top: 40, right: 40, bottom: 60, left: 40 },
          content: [
            text("body"),
            {
              type: "signature",
              signatories: [{ name: "Employer" }, { name: "{{who}}", title: "Employee" }],
            },
          ],
        },
        { who: "Asha" },
      ),
    );
    const p = pdf.pages[0]!;
    const employer = p.items.find((i) => i.str === "Employer")!;
    const asha = p.items.find((i) => i.str === "Asha")!;
    expect(p.height - p.items.find((i) => i.str === "Employee")!.y).toBeLessThan(80);
    expect(employer.x).toBeLessThan(asha.x);
  });
});
