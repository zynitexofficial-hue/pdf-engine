/** `{{path | formatter:arg}}` placeholders, formatters and showIf conditions. */

/** Innermost scope last. Loop items and page numbers are pushed on top of the data. */
export type Scope = readonly unknown[];

export interface FormatOptions {
  locale: string;
  timezone: string;
}

const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);

function segments(path: string): string[] {
  const segs = path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
  for (const s of segs) if (FORBIDDEN.has(s)) throw new Error(`Forbidden data path "${path}"`);
  return segs;
}

/** Look a path up, innermost scope first. `this` is the current loop item. Own properties only. */
export function lookup(scope: Scope, path: string): unknown {
  path = path.trim();
  if (path === "this" || path === ".") return scope.at(-1);
  const segs = segments(path);
  for (let i = scope.length - 1; i >= 0; i--) {
    let cur = scope[i];
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, segs[0]!)) continue;
    for (const s of segs) {
      if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, s)) return undefined;
      cur = (cur as Record<string, unknown>)[s];
    }
    return cur;
  }
  return undefined;
}

const toNum = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new Error(`expected a number, got ${JSON.stringify(v)}`);
  return n;
};
const toDate = (v: unknown) => {
  const d = v instanceof Date ? v : new Date(v as string);
  if (Number.isNaN(d.getTime())) throw new Error(`expected a date, got ${JSON.stringify(v)}`);
  return d;
};
const MAX_PAD = 1000;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const dec = (a?: string) => (a ? { minimumFractionDigits: +a, maximumFractionDigits: +a } : {});
type DateStyle = "full" | "long" | "medium" | "short";
/** "2021-07-12" is a calendar day; showing it in a zone behind UTC would make it the day before. */
const zone = (v: unknown, o: FormatOptions) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? "UTC" : o.timezone;

export const FORMATTERS: Record<string, (v: unknown, args: string[], o: FormatOptions) => unknown> = {
  /** number[:decimals] */
  number: (v, [d], o) => new Intl.NumberFormat(o.locale, dec(d)).format(toNum(v)),
  /** currency[:INR[:decimals[:narrow|symbol|code|name]]] — narrow (default) shows ₹ $ ₦ rather than US$ or NGN. */
  currency: (v, [code = "USD", d, display = "narrow"], o) =>
    new Intl.NumberFormat(o.locale, {
      style: "currency",
      currency: code,
      currencyDisplay: display === "narrow" ? "narrowSymbol" : (display as "symbol" | "code" | "name"),
      ...dec(d),
    }).format(toNum(v)),
  /** percent[:decimals] — 0.25 → 25% */
  percent: (v, [d], o) => new Intl.NumberFormat(o.locale, { style: "percent", ...dec(d) }).format(toNum(v)),
  /** date[:full|long|medium|short] */
  date: (v, [st = "medium"], o) =>
    new Intl.DateTimeFormat(o.locale, { dateStyle: st as DateStyle, timeZone: zone(v, o) }).format(toDate(v)),
  time: (v, [st = "short"], o) =>
    new Intl.DateTimeFormat(o.locale, { timeStyle: st as DateStyle, timeZone: o.timezone }).format(toDate(v)),
  datetime: (v, [d = "medium", t = "short"], o) =>
    new Intl.DateTimeFormat(o.locale, {
      dateStyle: d as DateStyle,
      timeStyle: t as DateStyle,
      timeZone: zone(v, o),
    }).format(toDate(v)),
  upper: (v) => s(v).toUpperCase(),
  lower: (v) => s(v).toLowerCase(),
  title: (v) =>
    s(v)
      .toLowerCase()
      .replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()),
  trim: (v) => s(v).trim(),
  truncate: (v, [n = "50", end = "…"]) => (s(v).length > +n ? s(v).slice(0, +n) + end : s(v)),
  default: (v, [fallback = ""]) => (v === undefined || v === null || v === "" ? fallback : v),
  // Capped: the length comes from the template, which may be untrusted.
  pad: (v, [len = "2", ch = "0"]) => s(v).padStart(Math.min(+len || 0, MAX_PAD), ch),
  join: (v, [sep = ", "]) => (Array.isArray(v) ? v.map(s).join(sep) : s(v)),
  yesno: (v, [yes = "Yes", no = "No"]) => (v ? yes : no),
};

/** Split on `sep` outside quotes; `unquote` strips the quotes (only for the final split into arguments). */
function split(expr: string, sep: string, unquote: boolean): string[] {
  const out = [""];
  let q = "";
  for (const ch of expr) {
    const quote = q ? ch === q : ch === "'" || ch === '"';
    if (quote) q = q ? "" : ch;
    if (!q && !quote && ch === sep) out.push("");
    else if (!quote || !unquote) out[out.length - 1] += ch;
  }
  return out.map((x) => x.trim());
}

function evaluate(expr: string, scope: Scope, o: FormatOptions): unknown {
  const [path, ...pipes] = split(expr, "|", false);
  let v = lookup(scope, path!);
  for (const pipe of pipes) {
    const [name, ...args] = split(pipe, ":", true);
    const f = FORMATTERS[name!];
    if (!f) throw new Error(`Unknown formatter "${name}" in {{${expr}}}`);
    try {
      v = f(v, args, o);
    } catch (e) {
      throw new Error(`{{${expr}}}: ${(e as Error).message}`, { cause: e });
    }
  }
  return v;
}

/** Replace placeholders. Missing values become "". */
export function fill(text: string, scope: Scope, o: FormatOptions): string {
  if (!text.includes("{{")) return text;
  return text.replace(/\{\{([^}]*)\}\}/g, (_, expr: string) => {
    const v = evaluate(expr, scope, o);
    return v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  });
}

function literal(raw: string): unknown {
  const t = raw.trim();
  if (/^(['"]).*\1$/.test(t)) return t.slice(1, -1);
  if (t === "true" || t === "false") return t === "true";
  if (t === "null") return null;
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : t;
}

/** "path", "!path", or "path OP value" with OP one of == != > < >= <=. */
export function test(cond: string | undefined, scope: Scope): boolean {
  if (cond === undefined) return true;
  const m = /^\s*(!?)\s*([^!=<>\s]+)\s*(?:(==|!=|>=|<=|>|<)(.*))?$/.exec(cond);
  if (!m) throw new Error(`Invalid showIf "${cond}"`);
  const v = lookup(scope, m[2]!);
  if (!m[3]) return m[1] ? !v || (Array.isArray(v) && !v.length) : !!v && !(Array.isArray(v) && !v.length);
  const r = literal(m[4]!);
  // Compare numerically when both sides look like numbers.
  const [a, b] = typeof r === "number" && v !== "" && Number.isFinite(Number(v)) ? [Number(v), r] : [v, r];
  switch (m[3]) {
    case "==":
      return a == b;
    case "!=":
      return a != b;
    case ">":
      return (a as number) > (b as number);
    case "<":
      return (a as number) < (b as number);
    case ">=":
      return (a as number) >= (b as number);
    default:
      return (a as number) <= (b as number);
  }
}
