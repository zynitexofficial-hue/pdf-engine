import { ZynPDFError } from "../errors/index.js";

export type Unit = "pt" | "mm" | "cm" | "in" | "px";
export type Length = number | string;

const PER_UNIT: Record<Unit, number> = { pt: 1, in: 72, mm: 72 / 25.4, cm: 72 / 2.54, px: 0.75 };
const LENGTH_RE = /^(-?\d*\.?\d+)\s*(pt|mm|cm|in|px)?$/;

/** Convert a length to points. Bare numbers (and unit-less strings) use `defaultUnit`. */
export function toPt(value: Length, defaultUnit: Unit = "pt", path?: string): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new ZynPDFError("SCHEMA_VALIDATION", `Invalid length ${value}`, { path });
    return value * PER_UNIT[defaultUnit];
  }
  const m = LENGTH_RE.exec(value.trim());
  if (!m) throw new ZynPDFError("SCHEMA_VALIDATION", `Invalid length "${value}"`, { path });
  return Number(m[1]) * PER_UNIT[(m[2] as Unit | undefined) ?? defaultUnit];
}

export type Dimension =
  | { kind: "pt"; value: number }
  | { kind: "percent"; value: number }
  | { kind: "auto" }
  | { kind: "flex"; value: number };

/** Parse a layout dimension: length, "50%", "auto", "flex" or "flex:2". */
export function parseDimension(value: Length | undefined, defaultUnit: Unit, path?: string): Dimension {
  if (value === undefined || value === "auto") return { kind: "auto" };
  if (typeof value === "string") {
    const v = value.trim();
    if (v === "flex") return { kind: "flex", value: 1 };
    const flex = /^flex:(\d*\.?\d+)$/.exec(v);
    if (flex) return { kind: "flex", value: Number(flex[1]) };
    const pct = /^(\d*\.?\d+)%$/.exec(v);
    if (pct) return { kind: "percent", value: Number(pct[1]) / 100 };
  }
  const pt = toPt(value, defaultUnit, path);
  if (pt < 0) throw new ZynPDFError("SCHEMA_VALIDATION", `Negative dimension "${value}"`, { path });
  return { kind: "pt", value: pt };
}

export function resolveDimension(d: Dimension, reference: number): number | undefined {
  if (d.kind === "pt") return d.value;
  if (d.kind === "percent") return d.value * reference;
  return undefined;
}

export interface Edges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type EdgesInput =
  | Length
  | [Length, Length]
  | [Length, Length, Length, Length]
  | { top?: Length; right?: Length; bottom?: Length; left?: Length };

/** CSS-like shorthand: 10 | [v, h] | [t, r, b, l] | { top, ... }. */
export function toEdges(value: EdgesInput | undefined, unit: Unit, path?: string): Edges {
  const p = (v: Length | undefined) => (v === undefined ? 0 : toPt(v, unit, path));
  if (value === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (Array.isArray(value)) {
    if (value.length === 2)
      return { top: p(value[0]), right: p(value[1]), bottom: p(value[0]), left: p(value[1]) };
    return { top: p(value[0]), right: p(value[1]), bottom: p(value[2]), left: p(value[3]) };
  }
  if (typeof value === "object")
    return { top: p(value.top), right: p(value.right), bottom: p(value.bottom), left: p(value.left) };
  const v = p(value);
  return { top: v, right: v, bottom: v, left: v };
}
