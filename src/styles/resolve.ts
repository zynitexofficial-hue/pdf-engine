import { ZynPDFError } from "../errors/index.js";
import { getPath } from "../compiler/path.js";
import type { Style, Theme } from "../schema/document.js";
import { toPt, type Unit } from "../units/index.js";

export interface BorderSide {
  width: number;
  color: string;
  style: "solid" | "dashed" | "dotted";
}

/** Fully resolved style; every value concrete and in points. */
export interface ResolvedStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  lineHeight: number; // multiplier of fontSize
  textAlign: "left" | "center" | "right" | "justify";
  letterSpacing: number;
  wordSpacing: number;
  textIndent: number;
  underline: boolean;
  strike: boolean;
  opacity: number;
  backgroundColor?: string;
  borderRadius: number;
  border: { top: BorderSide; right: BorderSide; bottom: BorderSide; left: BorderSide };
}

/** Properties that children inherit from their parent. Everything else applies to one box only. */
export const INHERITED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "color",
  "lineHeight",
  "textAlign",
  "letterSpacing",
  "wordSpacing",
] as const;

export const DEFAULT_THEME: Required<Pick<Theme, "colors" | "spacing" | "tokens">> & {
  typography: Required<NonNullable<Theme["typography"]>>;
} = {
  colors: { text: "#171717", primary: "#EA580C", secondary: "#171717", muted: "#737373", border: "#E5E7EB" },
  typography: { fontFamily: "Helvetica", fontSize: 10, lineHeight: 1.2, color: "#171717" },
  spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 32 },
  tokens: {},
};
export type ResolvedTheme = typeof DEFAULT_THEME;

export function mergeTheme(base: ResolvedTheme, t: Theme): ResolvedTheme {
  return {
    colors: { ...base.colors, ...t.colors },
    typography: { ...base.typography, ...t.typography },
    spacing: { ...base.spacing, ...t.spacing },
    tokens: { ...base.tokens, ...t.tokens },
  };
}

/** Replace "$colors.primary"-style tokens with theme values. Non-token values pass through. */
export function resolveToken<T>(value: T, theme: ResolvedTheme, path: string): T {
  if (typeof value !== "string" || !value.startsWith("$")) return value;
  const v = getPath(theme, value.slice(1));
  if (v === undefined || typeof v === "object")
    throw new ZynPDFError("SCHEMA_VALIDATION", `Unknown theme token "${value}"`, { path });
  return v as T;
}

const PROP_TOKEN = /^\$(colors|spacing|tokens|typography)\.[\w-]+$/;

/**
 * Resolve tokens inside component props. Only exact "$group.name" strings are tokens, so text such
 * as "$100" or "$ total" is left alone.
 */
export function resolvePropTokens(value: unknown, theme: ResolvedTheme, path: string): unknown {
  if (typeof value === "string") return PROP_TOKEN.test(value) ? resolveToken(value, theme, path) : value;
  if (Array.isArray(value)) return value.map((v, i) => resolvePropTokens(v, theme, `${path}[${i}]`));
  if (value && typeof value === "object" && !ArrayBuffer.isView(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolvePropTokens(v, theme, `${path}.${k}`)]),
    );
  return value;
}

export function resolveTokens<T extends object>(
  obj: T | undefined,
  theme: ResolvedTheme,
  path: string,
): T | undefined {
  if (!obj) return obj;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj))
    out[k] = Array.isArray(v)
      ? v.map((x, i) => resolveToken(x, theme, `${path}.${k}[${i}]`))
      : resolveToken(v, theme, `${path}.${k}`);
  return out as T;
}

export function baseStyle(theme: ResolvedTheme): ResolvedStyle {
  const none: BorderSide = { width: 0, color: "#000000", style: "solid" };
  return {
    fontFamily: theme.typography.fontFamily,
    fontSize: theme.typography.fontSize,
    fontWeight: 400,
    italic: false,
    color: theme.typography.color,
    lineHeight: theme.typography.lineHeight,
    textAlign: "left",
    letterSpacing: 0,
    wordSpacing: 0,
    textIndent: 0,
    underline: false,
    strike: false,
    opacity: 1,
    borderRadius: 0,
    border: { top: none, right: none, bottom: none, left: none },
  };
}

/** Child starts from parent's inheritable values and theme defaults for the rest. */
export function inheritStyle(parent: ResolvedStyle, theme: ResolvedTheme): ResolvedStyle {
  const s = baseStyle(theme);
  return {
    ...s,
    fontFamily: parent.fontFamily,
    fontSize: parent.fontSize,
    fontWeight: parent.fontWeight,
    italic: parent.italic,
    color: parent.color,
    lineHeight: parent.lineHeight,
    textAlign: parent.textAlign,
    letterSpacing: parent.letterSpacing,
    wordSpacing: parent.wordSpacing,
  };
}

/** Apply one style layer (already token-resolved) on top of a resolved style. */
export function applyStyle(
  target: ResolvedStyle,
  s: Style | undefined,
  unit: Unit,
  path: string,
): ResolvedStyle {
  if (!s) return target;
  const r: ResolvedStyle = { ...target, border: { ...target.border } };
  const pt = (v: number | string, p: string, u: Unit = unit) => toPt(v, u, `${path}.${p}`);
  const n = (v: number | string, p: string) => {
    const x = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(x))
      throw new ZynPDFError("SCHEMA_VALIDATION", `Expected a number, got "${v}"`, { path: `${path}.${p}` });
    return x;
  };
  if (s.fontFamily !== undefined) r.fontFamily = s.fontFamily;
  if (s.fontSize !== undefined) r.fontSize = pt(s.fontSize, "fontSize", "pt");
  if (r.fontSize <= 0)
    throw new ZynPDFError("SCHEMA_VALIDATION", "fontSize must be positive", { path: `${path}.fontSize` });
  if (s.fontWeight !== undefined)
    r.fontWeight = s.fontWeight === "bold" ? 700 : s.fontWeight === "normal" ? 400 : s.fontWeight;
  if (s.fontStyle !== undefined) r.italic = s.fontStyle === "italic";
  if (s.color !== undefined) r.color = s.color;
  if (s.backgroundColor !== undefined) r.backgroundColor = s.backgroundColor;
  if (s.opacity !== undefined) r.opacity = n(s.opacity, "opacity");
  if (s.textAlign !== undefined) r.textAlign = s.textAlign;
  if (s.lineHeight !== undefined) r.lineHeight = n(s.lineHeight, "lineHeight");
  if (r.lineHeight <= 0)
    throw new ZynPDFError("SCHEMA_VALIDATION", "lineHeight must be positive", { path: `${path}.lineHeight` });
  if (s.letterSpacing !== undefined) r.letterSpacing = pt(s.letterSpacing, "letterSpacing", "pt");
  if (s.wordSpacing !== undefined) r.wordSpacing = pt(s.wordSpacing, "wordSpacing", "pt");
  if (s.textIndent !== undefined) r.textIndent = pt(s.textIndent, "textIndent");
  if (s.underline !== undefined) r.underline = s.underline;
  if (s.strike !== undefined) r.strike = s.strike;
  if (s.borderRadius !== undefined) r.borderRadius = pt(s.borderRadius, "borderRadius");
  for (const side of ["top", "right", "bottom", "left"] as const) {
    const cap = side[0]!.toUpperCase() + side.slice(1);
    const w = (s as Record<string, unknown>)[`border${cap}Width`] ?? s.borderWidth;
    const c = (s as Record<string, unknown>)[`border${cap}Color`] ?? s.borderColor;
    r.border[side] = {
      width: w !== undefined ? pt(w as number | string, `border${cap}Width`) : r.border[side].width,
      color: (c as string | undefined) ?? r.border[side].color,
      style: s.borderStyle ?? r.border[side].style,
    };
  }
  if (r.opacity < 0 || r.opacity > 1)
    throw new ZynPDFError("SCHEMA_VALIDATION", "opacity must be between 0 and 1", {
      path: `${path}.opacity`,
    });
  return r;
}
