import { describe, expect, it } from "vitest";
import { parseDimension, toEdges, toPt } from "../../src/units/index.js";

describe("units", () => {
  it("converts to points", () => {
    expect(toPt("1in")).toBe(72);
    expect(toPt("25.4mm")).toBeCloseTo(72);
    expect(toPt("2.54cm")).toBeCloseTo(72);
    expect(toPt("96px")).toBe(72);
    expect(toPt(10, "mm")).toBeCloseTo(28.3465, 3);
    expect(toPt("10", "mm")).toBeCloseTo(28.3465, 3);
  });
  it("rejects invalid lengths", () => {
    expect(() => toPt("10furlongs")).toThrow(/Invalid length/);
    expect(() => toPt(Number.NaN)).toThrow();
    expect(() => parseDimension("-5mm", "pt")).toThrow(/Negative/);
  });
  it("parses dimensions", () => {
    expect(parseDimension("50%", "pt")).toEqual({ kind: "percent", value: 0.5 });
    expect(parseDimension("flex:2", "pt")).toEqual({ kind: "flex", value: 2 });
    expect(parseDimension(undefined, "pt")).toEqual({ kind: "auto" });
  });
  it("expands edge shorthands", () => {
    expect(toEdges([1, 2], "pt")).toEqual({ top: 1, right: 2, bottom: 1, left: 2 });
    expect(toEdges({ left: 3 }, "pt")).toEqual({ top: 0, right: 0, bottom: 0, left: 3 });
  });
});
