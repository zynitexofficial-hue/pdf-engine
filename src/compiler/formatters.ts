import { ZynPDFError } from "../errors/index.js";

export interface FormatContext {
  locale: string;
  timezone: string;
}
/** A formatter receives the bound value plus string arguments after ":" separators. */
export type Formatter = (value: unknown, args: string[], ctx: FormatContext) => unknown;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n))
    throw new ZynPDFError("TEMPLATE_BINDING", `Expected a number, got ${JSON.stringify(v)}`);
  return n;
};
const date = (v: unknown): Date => {
  const d =
    v instanceof Date ? v : typeof v === "string" || typeof v === "number" ? new Date(v) : new Date(NaN);
  if (Number.isNaN(d.getTime()))
    throw new ZynPDFError("TEMPLATE_BINDING", `Expected a date, got ${JSON.stringify(v)}`);
  return d;
};
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const digits = (a: string | undefined) => (a === undefined || a === "" ? undefined : Number(a));
const dateStyle = (a: string | undefined) => (a ?? "medium") as "full" | "long" | "medium" | "short";

export const BUILTIN_FORMATTERS: Record<string, Formatter> = {
  // currency:INR[:decimals]
  currency: (v, [code = "USD", dec], c) =>
    new Intl.NumberFormat(c.locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits(dec),
      maximumFractionDigits: digits(dec),
    }).format(num(v)),
  // number[:decimals]
  number: (v, [dec], c) =>
    new Intl.NumberFormat(c.locale, {
      minimumFractionDigits: digits(dec),
      maximumFractionDigits: digits(dec),
    }).format(num(v)),
  // percent[:decimals] — 0.25 → 25%
  percent: (v, [dec], c) =>
    new Intl.NumberFormat(c.locale, {
      style: "percent",
      minimumFractionDigits: digits(dec),
      maximumFractionDigits: digits(dec),
    }).format(num(v)),
  date: (v, [s], c) =>
    new Intl.DateTimeFormat(c.locale, { dateStyle: dateStyle(s), timeZone: c.timezone }).format(date(v)),
  time: (v, [s], c) =>
    new Intl.DateTimeFormat(c.locale, { timeStyle: dateStyle(s ?? "short"), timeZone: c.timezone }).format(
      date(v),
    ),
  datetime: (v, [s, t], c) =>
    new Intl.DateTimeFormat(c.locale, {
      dateStyle: dateStyle(s),
      timeStyle: dateStyle(t ?? "short"),
      timeZone: c.timezone,
    }).format(date(v)),
  upper: (v) => str(v).toUpperCase(),
  lower: (v) => str(v).toLowerCase(),
  title: (v) =>
    str(v)
      .toLowerCase()
      .replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()),
  capitalize: (v) => str(v).charAt(0).toUpperCase() + str(v).slice(1),
  trim: (v) => str(v).trim(),
  truncate: (v, [n = "50", suffix = "…"]) =>
    str(v).length > Number(n) ? str(v).slice(0, Number(n)) + suffix : str(v),
  default: (v, [fallback = ""]) => (v === undefined || v === null || v === "" ? fallback : v),
  pad: (v, [len = "2", ch = "0"]) => str(v).padStart(Number(len), ch),
  join: (v, [sep = ", "]) => (Array.isArray(v) ? v.map(str).join(sep) : str(v)),
  boolean: (v, [yes = "Yes", no = "No"]) => (v ? yes : no),
};
