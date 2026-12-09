import { ZynPDFError } from "../errors/index.js";

const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);

/** Parse "a.b[0].c" into segments; rejects prototype-polluting keys. */
export function parsePath(path: string): (string | number)[] {
  const segs: (string | number)[] = [];
  for (const part of path.split(".")) {
    const m = /^([^[\]]*)((?:\[\d+\])*)$/.exec(part);
    if (!m || (m[1] === "" && !m[2]))
      throw new ZynPDFError("TEMPLATE_BINDING", `Invalid data path "${path}"`);
    if (m[1]) segs.push(m[1]);
    for (const idx of m[2]!.matchAll(/\[(\d+)\]/g)) segs.push(Number(idx[1]));
  }
  for (const s of segs) {
    if (typeof s === "string" && FORBIDDEN.has(s))
      throw new ZynPDFError("SECURITY_VIOLATION", `Forbidden path segment "${s}" in "${path}"`);
  }
  return segs;
}

const MISSING = Symbol("missing");

/** Own-property-only walk. Returns MISSING when any segment is absent. */
function walk(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const seg of parsePath(path)) {
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, seg)) return MISSING;
    cur = (cur as Record<string | number, unknown>)[seg];
  }
  return cur;
}

/** Own-property-only lookup. Returns `undefined` when any segment is missing. */
export function getPath(root: unknown, path: string): unknown {
  const v = walk(root, path);
  return v === MISSING ? undefined : v;
}

export function hasPath(root: unknown, path: string): boolean {
  return walk(root, path) !== MISSING;
}

/** Scope chain: child scopes shadow parents without copying data. */
export class Scope {
  constructor(
    private readonly vars: Record<string, unknown>,
    private readonly parent?: Scope,
  ) {}

  child(vars: Record<string, unknown>): Scope {
    return new Scope(vars, this);
  }

  private owner(head: string): Scope | undefined {
    if (Object.hasOwn(this.vars, head)) return this;
    return this.parent?.owner(head);
  }

  has(path: string): boolean {
    const head = parsePath(path)[0];
    const s = typeof head === "string" ? this.owner(head) : undefined;
    return s ? hasPath(s.vars, path) : false;
  }

  get(path: string): unknown {
    const head = parsePath(path)[0];
    const s = typeof head === "string" ? this.owner(head) : undefined;
    return s ? getPath(s.vars, path) : undefined;
  }
}
