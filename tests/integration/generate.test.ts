import { describe, expect, it } from "vitest";
import {
  createEngine,
  createPDF,
  findRegions,
  regionsAt,
  ZynPDFError,
  type DocumentTemplate,
} from "../../src/index.js";
import { parsePdf } from "../helpers/pdf.js";

type Region = ReturnType<typeof findRegions>[number];

const doc = (body: DocumentTemplate["body"], extra: Partial<DocumentTemplate> = {}): DocumentTemplate => ({
  schemaVersion: "1.0",
  body,
  ...extra,
});

describe("generate", () => {
  it("creates a minimal PDF with metadata and all output forms", async () => {
    const r = await createPDF(
      doc([{ type: "text", props: { value: "Hello World" } }], {
        metadata: { title: "T", author: "Zynitex" },
      }),
    );
    expect(r.pageCount).toBe(1);
    const pdf = await parsePdf(r.toUint8Array());
    expect(pdf.pages[0]!.text).toBe("Hello World");
    expect(pdf.pages[0]!.width).toBeCloseTo(595.28, 1);
    expect(pdf.info.Title).toBe("T");
    expect(pdf.info.Author).toBe("Zynitex");
    expect(Buffer.from(r.toBase64(), "base64").equals(r.toBuffer())).toBe(true);
    const chunks: Buffer[] = [];
    for await (const c of r.toStream()) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).equals(r.toBuffer())).toBe(true);
    expect(r.toBuffer().subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("streams genuinely generated output", async () => {
    const s = createEngine().generateStream({
      template: doc([{ type: "text", props: { value: "Streamed" } }]),
    });
    const chunks: Buffer[] = [];
    for await (const c of s.stream) chunks.push(c as Buffer);
    expect((await parsePdf(Buffer.concat(chunks))).pages[0]!.text).toBe("Streamed");
  });

  it("paginates 1000 repeated rows with no loss or duplication", async () => {
    const items = Array.from({ length: 1000 }, (_, i) => ({ n: `ROW-${String(i).padStart(4, "0")}` }));
    const r = await createEngine().generate({
      template: doc([{ type: "text", repeat: { source: "items", as: "it" }, props: { value: "{{it.n}}" } }], {
        footer: [{ type: "text", props: { value: "Page {{page.current}} of {{page.total}}" } }],
      }),
      data: { items },
    });
    const pdf = await parsePdf(r.toUint8Array());
    expect(pdf.pages.length).toBe(r.pageCount);
    expect(r.pageCount).toBeGreaterThan(10);
    const rows = pdf.pages.flatMap((p) => p.items.filter((i) => i.str.startsWith("ROW-")).map((i) => i.str));
    expect(rows).toEqual(items.map((i) => i.n));
    pdf.pages.forEach((p, i) => expect(p.text).toContain(`Page ${i + 1} of ${r.pageCount}`));
    // body text never overlaps the footer
    for (const p of pdf.pages) {
      const footerY = p.items.find((i) => i.str.startsWith("Page "))!.y;
      for (const it of p.items.filter((i) => i.str.startsWith("ROW-")))
        expect(it.y).toBeLessThan(footerY - 8);
    }
  });

  it("splits long paragraphs across pages and respects widows/orphans", async () => {
    const value = Array.from({ length: 200 }, (_, i) => `w${i}`).join(" ");
    const engine = createEngine();
    const insp = engine.inspect({
      template: doc([{ id: "p", type: "text", props: { value }, style: { fontSize: 30 } }], {
        document: { pageSize: "A6", margin: 20 },
      }),
    });
    const frags = findRegions(insp, "p");
    expect(frags.length).toBe(insp.pageCount);
    expect(frags.length).toBeGreaterThan(1);
    frags.slice(0, -1).forEach((f) => expect(f.fragment.continues).toBe(true));
    frags.forEach((f) => expect(f.height).toBeGreaterThanOrEqual(2 * 36 - 0.01)); // ≥ 2 lines each
  });

  it("keeps headings with the next block and honours page breaks", async () => {
    const insp = createEngine().inspect({
      template: doc(
        [
          { type: "spacer", props: { size: 740 } },
          { id: "h", type: "heading", props: { value: "Section" } },
          { id: "para", type: "text", props: { value: "Body text" } },
          { type: "pageBreak" },
          { id: "after", type: "text", props: { value: "After break" } },
        ],
        { document: { pageSize: "A4", margin: 32 } },
      ),
    });
    expect(findRegions(insp, "h")[0]!.page).toBe(2);
    expect(findRegions(insp, "para")[0]!.page).toBe(2);
    expect(findRegions(insp, "after")[0]!.page).toBe(3);
  });

  it("places absolute components without consuming flow space", () => {
    const insp = createEngine().inspect({
      template: doc([
        { id: "a", type: "text", props: { value: "A" } },
        {
          id: "abs",
          type: "text",
          props: { value: "X" },
          layout: { position: "absolute", anchor: "page", x: "40mm", y: "80mm", width: "20mm" },
          style: { color: "#f00" },
        },
        { id: "b", type: "text", props: { value: "B" } },
      ]),
    });
    const [a, abs, b] = ["a", "abs", "b"].map((id) => findRegions(insp, id)[0]!) as [Region, Region, Region];
    expect(b.y).toBeCloseTo(a.y + a.height, 5);
    expect(abs.x).toBeCloseTo(113.39, 1);
    expect(abs.y).toBeCloseTo(226.77, 1);
    expect(abs.width).toBeCloseTo(56.69, 1);
    expect(regionsAt(insp, 1, abs.x + 1, abs.y + 1)[0]!.id).toBe("abs");
  });

  it("lays out rows with fixed, auto and flex widths", () => {
    const insp = createEngine().inspect({
      template: doc(
        [
          {
            type: "row",
            layout: { gap: 10 },
            children: [
              { id: "fixed", type: "text", props: { value: "F" }, layout: { width: 100 } },
              { id: "flex", type: "text", props: { value: "grow" }, layout: { flex: 1 } },
              { id: "pct", type: "text", props: { value: "P" }, layout: { width: "25%" } },
            ],
          },
        ],
        { document: { pageSize: { width: 420, height: 300 }, margin: 10 } },
      ),
    });
    const [f, fl, p] = ["fixed", "flex", "pct"].map((id) => findRegions(insp, id)[0]!) as [
      Region,
      Region,
      Region,
    ];
    expect(f.width).toBe(100);
    expect(p.width).toBeCloseTo((400 - 20) * 0.25, 5);
    expect(fl.width).toBeCloseTo(400 - 20 - 100 - 95, 5);
    expect(fl.x).toBeCloseTo(10 + 100 + 10, 5);
    expect(p.x + p.width).toBeCloseTo(410, 5);
  });

  it("computes receipt height from content", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({ type: "text", props: { value: `Line ${i}` } }));
    const r = await createEngine().generate({
      template: doc(lines, {
        document: { mode: "receipt", pageSize: { width: "80mm", height: "auto" }, margin: "3mm" },
      }),
      options: { includeLayout: true },
    });
    const page = r.layout!.pages[0]!;
    expect(r.pageCount).toBe(1);
    expect(page.width).toBeCloseTo(226.77, 1);
    expect(page.height).toBeCloseTo(2 * 8.5 + 40 * 12, 0);
    await expect(
      createEngine().generate({
        template: doc(lines, { document: { mode: "receipt", pageSize: "RECEIPT58", maxHeight: "50mm" } }),
      }),
    ).rejects.toThrow(/exceeds document.maxHeight/);
  });

  it("supports conditions, repeats with empty states, reusable components and named styles", () => {
    const engine = createEngine().registerComponent({
      type: "sig",
      template: {
        parameters: { who: "Owner" },
        body: { type: "text", props: { value: "Signed: {{params.who}}" } },
      },
    });
    const t = doc(
      [
        {
          id: "paid",
          type: "text",
          when: { field: "status", operator: "eq", value: "paid" },
          props: { value: "PAID" },
        },
        {
          id: "due",
          type: "text",
          when: { field: "status", operator: "ne", value: "paid" },
          props: { value: "DUE" },
        },
        {
          id: "item",
          type: "text",
          repeat: { source: "items", empty: { id: "none", type: "text", props: { value: "No items" } } },
          props: { value: "{{item}}" },
        },
        { id: "local", type: "component", props: { name: "hdr", parameters: { title: "{{company}}" } } },
        { id: "global", type: "component", props: { name: "sig" } },
      ],
      {
        components: {
          hdr: {
            body: { type: "heading", styleName: ["brand", "big"], props: { value: "{{params.title}}" } },
          },
        },
        styles: { brand: { color: "#ff0000" }, big: { fontSize: 30 } },
      },
    );
    const compiled = engine.compile(t, { status: "paid", items: [], company: "Zynitex" });
    expect(compiled.map((n) => n.id)).toEqual(["paid", "none", "local", "global"]);
    expect(compiled[2]!.props.value).toBe("Zynitex");
    expect(compiled[2]!.style).toMatchObject({ color: "#ff0000", fontSize: 30, fontWeight: 700 });
    expect(compiled[3]!.props.value).toBe("Signed: Owner");
  });

  it("gives repeated instances unique, stable ids", () => {
    const compiled = createEngine().compile(
      doc([
        {
          id: "row",
          type: "stack",
          repeat: { source: "rows", as: "r" },
          children: [
            { id: "cell", type: "text", repeat: { source: "r.cells", as: "c" }, props: { value: "{{c}}" } },
          ],
        },
      ]),
      {
        rows: [{ cells: ["a", "b"] }, { cells: ["c"] }],
      },
    );
    expect(compiled.map((n) => n.instanceId)).toEqual(["row#0", "row#1"]);
    expect(compiled[0]!.children.map((n) => n.instanceId)).toEqual(["cell#0#0", "cell#0#1"]);
    expect(compiled[1]!.children[0]!.id).toBe("cell");
  });

  it("does not mutate template or data and is safe under concurrency", async () => {
    const engine = createEngine();
    const t = doc([{ type: "text", repeat: { source: "xs" }, props: { value: "{{item}}" } }]);
    const data = { xs: ["a", "b"] };
    const snapshot = JSON.stringify([t, data]);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => engine.generate({ template: t, data: { xs: [`doc-${i}`] } })),
    );
    const texts = await Promise.all(
      results.map(async (r) => (await parsePdf(r.toUint8Array())).pages[0]!.text),
    );
    expect(texts).toEqual(Array.from({ length: 8 }, (_, i) => `doc-${i}`));
    await engine.generate({ template: t, data });
    expect(JSON.stringify([t, data])).toBe(snapshot);
  });

  it("resolves theme tokens in props but leaves plain text alone", () => {
    const [shape, txt] = createEngine().compile(
      doc([
        { type: "circle", props: { radius: 5, fill: "$colors.primary" } },
        { type: "text", props: { value: "$100 off" } },
      ]),
    );
    expect(shape!.props.fill).toBe("#EA580C");
    expect(txt!.props.value).toBe("$100 off");
  });

  it("registers templates and themes", () => {
    const engine = createEngine()
      .registerTheme("brand", { colors: { primary: "#123456" } })
      .registerTemplate(
        "hello",
        doc([{ type: "text", props: { value: "Hi {{name}}" }, style: { color: "$colors.primary" } }], {
          theme: "brand",
        }),
      );
    const [n] = engine.compile("hello", { name: "Ana" });
    expect(n!.props.value).toBe("Hi Ana");
    expect(n!.style.color).toBe("#123456");
  });
});

describe("errors and security", () => {
  const engine = createEngine();
  const fail = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      expect(e).toBeInstanceOf(ZynPDFError);
      return e as ZynPDFError;
    }
    throw new Error("expected failure");
  };

  it("reports schema errors with JSON paths", () => {
    const e = fail(() =>
      engine.compile(doc([{ type: "text", props: { value: "x" }, style: { fontSize: -1 } }])),
    );
    expect(e.code).toBe("SCHEMA_VALIDATION");
    expect(e.issues[0]!.path).toBe("body[0].style.fontSize");
    expect(fail(() => engine.compile({ schemaVersion: "9.9" })).code).toBe("UNSUPPORTED_SCHEMA_VERSION");
    expect(
      fail(() => engine.compile(doc([{ type: "text", props: { value: "x" }, bogus: 1 } as never]))).code,
    ).toBe("SCHEMA_VALIDATION");
  });

  it("reports unknown components and invalid props with ids", () => {
    const e = fail(() => engine.compile(doc([{ id: "t1", type: "texxt" }])));
    expect(e.code).toBe("UNKNOWN_COMPONENT");
    expect(e.path).toBe("body[0].type");
    const p = fail(() => engine.compile(doc([{ id: "t2", type: "text", props: { value: "x", extra: 1 } }])));
    expect(p.code).toBe("INVALID_COMPONENT_PROPERTY");
    expect(p.componentId).toBe("t2");
  });

  it("detects circular components, depth and repeat limits", () => {
    expect(
      fail(() =>
        engine.compile(
          doc([{ type: "component", props: { name: "a" } }], {
            components: {
              a: { body: { type: "component", props: { name: "b" } } },
              b: { body: { type: "component", props: { name: "a" } } },
            },
          }),
        ),
      ).code,
    ).toBe("CIRCULAR_REFERENCE");
    let deep: { type: string; children?: unknown[] } = { type: "text" };
    for (let i = 0; i < 100; i++) deep = { type: "stack", children: [deep] };
    expect(fail(() => engine.compile(doc([deep as never]))).code).toBe("RESOURCE_LIMIT_EXCEEDED");
    const small = createEngine({ limits: { maxRepeat: 10 } });
    expect(
      fail(() =>
        small.compile(doc([{ type: "text", repeat: { source: "xs" }, props: { value: "{{item}}" } }]), {
          xs: Array(11).fill(1),
        }),
      ).code,
    ).toBe("RESOURCE_LIMIT_EXCEEDED");
  });

  it("blocks prototype access and file-path fonts in templates", () => {
    expect(
      fail(() => engine.compile(doc([{ type: "text", props: { value: "{{__proto__.x}}" } }]))).code,
    ).toBe("SECURITY_VIOLATION");
    expect(
      fail(() => engine.compile(doc([], { fonts: { X: { normal: "C:/Windows/Fonts/arial.ttf" } } }))).code,
    ).toBe("SECURITY_VIOLATION");
  });

  it("errors on missing glyphs in strict mode and warns otherwise", async () => {
    const t = doc([{ type: "text", props: { value: "₹100" } }]);
    expect(fail(() => engine.layout({ template: t })).code).toBe("MISSING_GLYPH");
    const r = await createEngine({ strict: false }).generate({ template: t });
    expect(r.warnings[0]?.code).toBe("MISSING_GLYPH");
  });

  it("refuses oversized unsplittable content instead of truncating", () => {
    const t = doc([{ type: "rectangle", props: { fill: "#000" }, layout: { height: 2000 } }]);
    expect(fail(() => engine.layout({ template: t })).code).toBe("CONTENT_OVERFLOW");
    const clipped = createEngine({ strict: false }).layout({
      template: doc([
        {
          type: "rectangle",
          props: { fill: "#000" },
          layout: { height: 2000 },
          pagination: { overflow: "clip" },
        },
      ]),
    });
    expect(clipped.pages.length).toBe(1);
    expect(clipped.warnings[0]?.code).toBe("CONTENT_OVERFLOW");
  });

  it("cancels via AbortSignal and enforces page limits", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      engine.generate({
        template: doc([{ type: "text", props: { value: "x" } }]),
        options: { signal: ac.signal },
      }),
    ).rejects.toMatchObject({ code: "CANCELLED" });
    const tiny = createEngine({ limits: { maxPages: 2 } });
    expect(
      fail(() =>
        tiny.layout({
          template: doc([
            { type: "pageBreak" },
            { type: "pageBreak" },
            { type: "pageBreak" },
            { type: "text", props: { value: "x" } },
          ]),
        }),
      ).code,
    ).toBe("RESOURCE_LIMIT_EXCEEDED");
  });

  it("validate() returns structured issues instead of throwing", () => {
    const v = engine.validate(doc([{ type: "text", props: {} }]));
    expect(v.valid).toBe(false);
    expect(v.errors[0]!.path).toBe("body[0].props.value");
  });

  it("exposes a JSON Schema", () => {
    const s = engine.getSchema();
    expect(s.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect((s["x-zynpdf-component-props"] as Record<string, unknown>).text).toBeTruthy();
    expect(engine.getSupportedSchemaVersions()).toEqual(["1.0"]);
  });
});
