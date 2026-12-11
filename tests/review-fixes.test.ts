import { afterEach, describe, expect, it, vi } from "vitest";
import { renderCustomPdf, type CustomDocDefinition } from "../src/index.js";
import { fill } from "../src/template.js";
import { parsePdf } from "./helpers/pdf.js";

const text = (t: string) => ({ type: "text" as const, text: t });
const collect = () => {
  const warnings: string[] = [];
  return { warnings, onWarning: (m: string) => warnings.push(m) };
};

afterEach(() => vi.restoreAllMocks());

describe("review fixes", () => {
  it("caps pad so a template cannot build huge strings", () => {
    expect(fill("{{x | pad:50000000}}", [{ x: 1 }], { locale: "en", timezone: "UTC" })).toHaveLength(1000);
  });

  it("stops reading a remote asset once it passes the size cap", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        sent++;
        c.enqueue(new Uint8Array(1024 * 1024)); // endless, and no Content-Length header
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
    const def: CustomDocDefinition = {
      content: [{ type: "image", src: "http://93.184.216.34/big.png", placeholder: false }],
    };
    await expect(renderCustomPdf(def)).rejects.toThrow(/larger than/);
    expect(sent).toBeLessThan(25);
  });

  it("accepts a $schema key in JSON templates", async () => {
    const def = JSON.parse(
      '{"$schema": "./schemas/document.schema.json", "content": [{"type": "text", "text": "hi"}]}',
    );
    await expect(renderCustomPdf(def)).resolves.toBeInstanceOf(Buffer);
  });

  it("keeps flowing table rows after a row taller than a page", async () => {
    const long = Array.from({ length: 1500 }, (_, i) => `w${i}`).join(" ");
    const rows = Array.from({ length: 40 }, (_, i) => [`row${i}`]);
    const pdf = await parsePdf(
      await renderCustomPdf({
        pageSize: "A6",
        content: [{ type: "table", widths: ["*"], body: [["first"], [long], ...rows] }],
      }),
    );
    const visible = pdf.pages.flatMap((p) => p.items.filter((i) => /^row\d+$/.test(i.str) && i.y < p.height));
    expect(visible).toHaveLength(40);
  });

  it("skips empty QR codes and barcodes with a warning instead of failing", async () => {
    const w = collect();
    const pdf = await renderCustomPdf(
      { content: [{ type: "qr", value: "{{url}}" }, { type: "barcode", value: "{{code}}" }, text("ok")] },
      {},
      w,
    );
    expect((await parsePdf(pdf)).pages[0]!.text).toBe("ok");
    expect(w.warnings).toEqual(["qr: empty value, nothing drawn", "barcode: empty value, nothing drawn"]);
  });

  it("shows date-only values on the same day in every timezone", () => {
    const o = { locale: "en-US", timezone: "America/New_York" };
    expect(fill("{{d | date:long}}", [{ d: "2021-07-12" }], o)).toBe("July 12, 2021");
    expect(fill("{{d | date:long}}", [{ d: "2021-07-12T02:00:00Z" }], o)).toBe("July 11, 2021");
  });

  it("measures absolutePosition from the page corner inside header and columns", async () => {
    const pdf = await parsePdf(
      await renderCustomPdf({
        header: { blocks: [{ ...text("HEAD"), absolutePosition: { x: 300, y: 100 } }] },
        content: [
          {
            type: "columns",
            columns: [[text("a")], [{ ...text("COL"), absolutePosition: { x: 200, y: 400 } }]],
          },
        ],
      }),
    );
    const at = (s: string) => pdf.pages[0]!.items.find((i) => i.str === s)!;
    expect(at("HEAD").x).toBeCloseTo(300, 0);
    expect(at("COL").x).toBeCloseTo(200, 0);
  });

  it("reports a broken header image once, not once per page", async () => {
    const w = collect();
    await renderCustomPdf(
      {
        header: { blocks: [{ type: "image", src: "data:image/png;base64,AAAA", width: 40 }] },
        content: [text("1"), { type: "pageBreak" }, text("2"), { type: "pageBreak" }, text("3")],
      },
      {},
      w,
    );
    expect(w.warnings).toHaveLength(1);
  });
});
