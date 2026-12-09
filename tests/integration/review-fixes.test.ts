import { describe, expect, it } from "vitest";
import { createEngine, ZynPDFError, type DocumentTemplate } from "../../src/index.js";

const doc = (body: DocumentTemplate["body"], extra: Partial<DocumentTemplate> = {}): DocumentTemplate => ({
  schemaVersion: "1.0",
  body,
  ...extra,
});
const rows = (n: number) => Array.from({ length: n }, () => ({ type: "text", props: { value: "row" } }));
const fail = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected an error");
};

describe("review fixes", () => {
  it("breaks a 50,000-character word quickly", () => {
    const t = performance.now();
    const r = createEngine().layout({
      template: doc([{ type: "text", props: { value: "x".repeat(50_000) } }]),
    });
    expect(performance.now() - t).toBeLessThan(1500);
    expect(r.pages.length).toBeGreaterThan(1);
  });

  it("rejects unsafe href on plain text", () => {
    const e = fail(() =>
      createEngine().compile(
        doc([{ type: "text", props: { value: "Pay", href: "javascript:app.alert(1)" } }]),
      ),
    );
    expect((e as ZynPDFError).code).toBe("INVALID_COMPONENT_PROPERTY");
  });

  it("uses a 32pt default margin whatever the document unit", () => {
    const r = createEngine().layout({
      template: doc([{ type: "text", props: { value: "a" } }], { document: { unit: "mm" } }),
    });
    expect(r.pages[0]!.contentBox.x).toBeCloseTo(32);
  });

  it("validates layout and style values that come from data", () => {
    const e1 = fail(() =>
      createEngine().compile(
        doc([{ type: "text", props: { value: "a" }, style: { fontSize: "{{s}}" } } as never]),
        {
          s: -40,
        },
      ),
    );
    expect(e1).toBeInstanceOf(ZynPDFError);
    const e2 = fail(() =>
      createEngine().compile(
        doc([{ type: "text", props: { value: "a" }, layout: { width: "{{w}}" } } as never]),
        {
          w: { a: 1 },
        },
      ),
    );
    expect(e2).toBeInstanceOf(ZynPDFError);
    expect((e2 as ZynPDFError).code).toBe("SCHEMA_VALIDATION");
  });

  it('turns missing data into "" with missingValue "empty", even through formatters', () => {
    const [n] = createEngine({ missingValue: "empty" }).compile(
      doc([{ type: "text", props: { value: "{{nope | upper}}" } }]),
    );
    expect(n!.props.value).toBe("");
  });

  it("reports a repeated footer warning once", () => {
    const r = createEngine({ strict: false }).layout({
      template: doc(rows(200), { footer: [{ type: "text", props: { value: "₹ {{page.current}}" } }] }),
    });
    expect(r.pages.length).toBeGreaterThan(2);
    expect(r.warnings.filter((w) => w.code === "MISSING_GLYPH")).toHaveLength(1);
  });

  it("does not count per-page header/footer nodes against maxNodes", () => {
    const r = createEngine({ limits: { maxNodes: 200 } }).layout({
      template: doc(rows(150), {
        footer: [
          { type: "text", props: { value: "{{page.current}}" } },
          { type: "text", props: { value: "b" } },
        ],
      }),
    });
    expect(r.pages.length).toBeGreaterThan(1);
  });

  it("converges when a header only appears once there are several pages", () => {
    const r = createEngine().layout({
      template: doc(rows(80), {
        header: [
          {
            id: "multi",
            type: "text",
            when: { field: "page.total", operator: "gt", value: 1 },
            props: { value: "a\nb\nc\nd\ne\nf" },
          },
        ],
      }),
    });
    expect(r.pages.length).toBeGreaterThan(1);
    expect(r.pages[0]!.regions.some((g) => g.id === "multi")).toBe(true);
  });
});
