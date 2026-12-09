import { describe, expect, it } from "vitest";
import { interpolate, type BindingContext } from "../../src/compiler/bindings.js";
import { evaluateCondition } from "../../src/compiler/conditions.js";
import { BUILTIN_FORMATTERS } from "../../src/compiler/formatters.js";
import { getPath, Scope } from "../../src/compiler/path.js";
import { Diagnostics } from "../../src/errors/index.js";

const ctx = (
  data: Record<string, unknown>,
  missing: BindingContext["missing"] = "error",
): BindingContext => ({
  scope: new Scope(data),
  formatters: new Map(Object.entries(BUILTIN_FORMATTERS)),
  format: { locale: "en-IN", timezone: "Asia/Kolkata" },
  missing,
  diagnostics: new Diagnostics(false),
  path: "t",
});

describe("paths", () => {
  it("reads nested paths and indexes", () => {
    expect(getPath({ a: { b: [{ c: 5 }] } }, "a.b[0].c")).toBe(5);
    expect(getPath({ a: 1 }, "a.b")).toBeUndefined();
  });
  it("blocks prototype traversal", () => {
    expect(() => getPath({}, "__proto__.polluted")).toThrow(/Forbidden/);
    expect(() => getPath({}, "a.constructor")).toThrow(/Forbidden/);
    expect(getPath({}, "toString")).toBeUndefined(); // inherited props are not visible
  });
});

describe("bindings", () => {
  it("interpolates and preserves single-binding types", () => {
    expect(interpolate("Hi {{u.name}}!", ctx({ u: { name: "A" } }))).toBe("Hi A!");
    expect(interpolate("{{n}}", ctx({ n: 42 }))).toBe(42);
    expect(interpolate("{{ list }}", ctx({ list: [1, 2] }))).toEqual([1, 2]);
  });
  it("supports escapes and formatters", () => {
    expect(interpolate("\\{{x}} {{x}}", ctx({ x: 1 }))).toBe("{{x}} 1");
    expect(interpolate("{{t | currency:INR}}", ctx({ t: 2500 }))).toBe("₹2,500.00");
    expect(interpolate("{{n | pad:4}}", ctx({ n: 7 }))).toBe("0007");
    expect(interpolate("{{s | truncate:3:'..'}}", ctx({ s: "abcdef" }))).toBe("abc..");
    expect(interpolate("{{missing | default:'n/a'}}", ctx({}))).toBe("n/a");
    expect(interpolate("{{d | date:short}}", ctx({ d: "2026-01-31T20:00:00Z" }))).toBe("01/02/26");
  });
  it("applies missing-value policies", () => {
    expect(() => interpolate("{{nope}}", ctx({}))).toThrow(/Missing data/);
    expect(interpolate("a{{nope}}b", ctx({}, "empty"))).toBe("ab");
    const c = ctx({}, "warn");
    interpolate("{{nope}}", c);
    expect(c.diagnostics.warnings[0]?.code).toBe("MISSING_DATA");
  });
  it("rejects unknown formatters and bad input", () => {
    expect(() => interpolate("{{x | evil}}", ctx({ x: 1 }))).toThrow(/Unknown formatter/);
    expect(() => interpolate("{{x | currency:INR}}", ctx({ x: "abc" }))).toThrow(/Expected a number/);
  });
});

describe("conditions", () => {
  const s = new Scope({ status: "paid", total: 10, tags: ["a"], empty: [] });
  it("evaluates operators and groups", () => {
    expect(evaluateCondition({ field: "status", operator: "eq", value: "paid" }, s, "w")).toBe(true);
    expect(evaluateCondition({ field: "total", operator: "gte", value: 10 }, s, "w")).toBe(true);
    expect(evaluateCondition({ field: "total", operator: "gt", value: "5" }, s, "w")).toBe(false); // no type coercion
    expect(evaluateCondition({ field: "tags", operator: "contains", value: "a" }, s, "w")).toBe(true);
    expect(evaluateCondition({ field: "status", operator: "in", value: ["paid", "due"] }, s, "w")).toBe(true);
    expect(evaluateCondition({ field: "nope", operator: "exists" }, s, "w")).toBe(false);
    expect(evaluateCondition({ field: "empty", operator: "empty" }, s, "w")).toBe(true);
    expect(
      evaluateCondition(
        {
          and: [
            { field: "status", operator: "startsWith", value: "pa" },
            { not: { field: "total", operator: "lt", value: 5 } },
          ],
        },
        s,
        "w",
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        {
          or: [
            { field: "status", operator: "eq", value: "x" },
            { field: "status", operator: "endsWith", value: "id" },
          ],
        },
        s,
        "w",
      ),
    ).toBe(true);
  });
  it("validates operator arguments", () => {
    expect(() => evaluateCondition({ field: "status", operator: "in", value: "paid" }, s, "w")).toThrow(
      /array/,
    );
  });
});
