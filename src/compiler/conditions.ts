import { ZynPDFError } from "../errors/index.js";
import type { Condition } from "../schema/document.js";
import type { Scope } from "./path.js";

const isEmpty = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === "" ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === "object" && Object.keys(v as object).length === 0);

const cmp = (a: unknown, b: unknown): number | undefined => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return undefined;
};

export function evaluateCondition(cond: Condition, scope: Scope, path: string): boolean {
  if ("and" in cond) return cond.and.every((c, i) => evaluateCondition(c, scope, `${path}.and[${i}]`));
  if ("or" in cond) return cond.or.some((c, i) => evaluateCondition(c, scope, `${path}.or[${i}]`));
  if ("not" in cond) return !evaluateCondition(cond.not, scope, `${path}.not`);
  const v = scope.get(cond.field);
  const t = cond.value;
  switch (cond.operator) {
    case "eq":
      return v === t;
    case "ne":
      return v !== t;
    case "gt": {
      const c = cmp(v, t);
      return c !== undefined && c > 0;
    }
    case "gte": {
      const c = cmp(v, t);
      return c !== undefined && c >= 0;
    }
    case "lt": {
      const c = cmp(v, t);
      return c !== undefined && c < 0;
    }
    case "lte": {
      const c = cmp(v, t);
      return c !== undefined && c <= 0;
    }
    case "contains":
      return Array.isArray(v)
        ? v.includes(t)
        : typeof v === "string" && typeof t === "string" && v.includes(t);
    case "startsWith":
      return typeof v === "string" && typeof t === "string" && v.startsWith(t);
    case "endsWith":
      return typeof v === "string" && typeof t === "string" && v.endsWith(t);
    case "in":
    case "notIn": {
      if (!Array.isArray(t))
        throw new ZynPDFError("INVALID_CONDITION", `"${cond.operator}" requires an array value`, { path });
      return cond.operator === "in" ? t.includes(v) : !t.includes(v);
    }
    case "exists":
      return scope.has(cond.field);
    case "empty":
      return isEmpty(v);
    case "notEmpty":
      return !isEmpty(v);
  }
}
