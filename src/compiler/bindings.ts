import { Diagnostics, ZynPDFError } from "../errors/index.js";
import type { FormatContext, Formatter } from "./formatters.js";
import type { Scope } from "./path.js";

export type MissingValuePolicy = "error" | "empty" | "warn";

export interface BindingContext {
  scope: Scope;
  formatters: ReadonlyMap<string, Formatter>;
  format: FormatContext;
  missing: MissingValuePolicy;
  diagnostics: Diagnostics;
  path: string;
}

const TOKEN = /\\\{\{|\{\{\s*([^}]*?)\s*\}\}/g;

/** Split "a | f:x:y" honouring quoted args ('…' or "…"). */
function splitPipes(expr: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | null = null;
  for (const ch of expr) {
    if (q) {
      if (ch === q) q = null;
      cur += ch;
    } else if (ch === "'" || ch === '"') {
      q = ch;
      cur += ch;
    } else if (ch === "|") {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /'([^']*)'|"([^"]*)"|([^:]+)|(?<=:)(?=:|$)/g;
  for (const m of s.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]?.trim() ?? "");
  return out;
}

function evaluate(expr: string, ctx: BindingContext): unknown {
  const [head, ...pipes] = splitPipes(expr);
  if (!head) throw new ZynPDFError("TEMPLATE_BINDING", `Empty binding "{{${expr}}}"`, { path: ctx.path });
  let value: unknown;
  // Literals: quoted string or number, useful with formatters like {{ 'x' | upper }}.
  const lit = /^'([^']*)'$|^"([^"]*)"$/.exec(head);
  if (lit) value = lit[1] ?? lit[2];
  else if (/^-?\d+(\.\d+)?$/.test(head)) value = Number(head);
  else {
    const hasDefault = pipes.some((p) => p.split(":")[0]!.trim() === "default");
    if (!ctx.scope.has(head) && !hasDefault) {
      const msg = `Missing data for "{{${head}}}"`;
      if (ctx.missing === "error") throw new ZynPDFError("MISSING_DATA", msg, { path: ctx.path });
      if (ctx.missing === "warn") ctx.diagnostics.warn("MISSING_DATA", msg, ctx.path);
      return "";
    }
    value = ctx.scope.get(head);
  }
  for (const pipe of pipes) {
    const [name, ...args] = splitArgs(pipe);
    const fmt = ctx.formatters.get(name ?? "");
    if (!fmt) throw new ZynPDFError("UNKNOWN_FORMATTER", `Unknown formatter "${name}"`, { path: ctx.path });
    try {
      value = fmt(value, args, ctx.format);
    } catch (e) {
      if (e instanceof ZynPDFError) throw new ZynPDFError(e.code, e.message, { path: ctx.path });
      throw new ZynPDFError("TEMPLATE_BINDING", `Formatter "${name}" failed: ${(e as Error).message}`, {
        path: ctx.path,
      });
    }
  }
  return value;
}

/**
 * Interpolate `{{ path | formatter:arg }}` bindings. A string that is exactly one binding keeps the
 * bound value's type (number, boolean, array…); otherwise values are stringified. `\{{` escapes.
 */
export function interpolate(input: string, ctx: BindingContext): unknown {
  if (!input.includes("{{")) return input;
  const single = /^\{\{\s*([^}]*?)\s*\}\}$/.exec(input);
  if (single) return evaluate(single[1]!, ctx);
  return input.replace(TOKEN, (m, expr: string | undefined) => {
    if (expr === undefined) return "{{";
    const v = evaluate(expr, ctx);
    return v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  });
}

/** Deep-interpolate strings inside plain JSON values. Never mutates input. */
export function bindValue(value: unknown, ctx: BindingContext): unknown {
  if (typeof value === "string") return interpolate(value, ctx);
  if (Array.isArray(value)) return value.map((v, i) => bindValue(v, { ...ctx, path: `${ctx.path}[${i}]` }));
  if (value && typeof value === "object" && !ArrayBuffer.isView(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = bindValue(v, { ...ctx, path: `${ctx.path}.${k}` });
    return out;
  }
  return value;
}
