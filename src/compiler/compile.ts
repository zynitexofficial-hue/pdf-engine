import type { z } from "zod";
import type { CompiledNode, ComponentDefinition } from "../components/types.js";
import { Diagnostics, ZynPDFError } from "../errors/index.js";
import {
  layoutSchema,
  styleSchema,
  type ComponentNode,
  type LayoutProps,
  type Style,
} from "../schema/document.js";
import {
  applyStyle,
  inheritStyle,
  resolvePropTokens,
  resolveTokens,
  type ResolvedStyle,
  type ResolvedTheme,
} from "../styles/resolve.js";
import type { Unit } from "../units/index.js";
import { bindValue, type BindingContext, type MissingValuePolicy } from "./bindings.js";
import { evaluateCondition } from "./conditions.js";
import type { FormatContext, Formatter } from "./formatters.js";
import type { Scope } from "./path.js";

export interface JsonComponent {
  parameters?: Record<string, unknown>;
  body: ComponentNode;
}

export interface Limits {
  maxDepth: number;
  maxNodes: number;
  maxRepeat: number;
}

export interface CompileEnv {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registry: ReadonlyMap<string, ComponentDefinition<any>>;
  formatters: ReadonlyMap<string, Formatter>;
  localComponents: Readonly<Record<string, JsonComponent>>;
  globalComponents: ReadonlyMap<string, JsonComponent>;
  styles: Readonly<Record<string, Style>>;
  theme: ResolvedTheme;
  unit: Unit;
  format: FormatContext;
  missing: MissingValuePolicy;
  diagnostics: Diagnostics;
  limits: Limits;
  checkAbort(): void;
  /** Shared node counter across a whole document. */
  counter: { nodes: number };
}

interface Frame {
  scope: Scope;
  parentStyle: ResolvedStyle;
  depth: number;
  suffix: string; // repeat instance suffix, e.g. "#2.0"
  components: string[]; // component expansion stack
}

/** Compile a list of template nodes: conditions, repetition, component refs, bindings, styles. */
export function compileNodes(
  nodes: readonly ComponentNode[] | undefined,
  basePath: string,
  env: CompileEnv,
  frame: Frame,
): CompiledNode[] {
  const out: CompiledNode[] = [];
  (nodes ?? []).forEach((n, i) => out.push(...compileNode(n, `${basePath}[${i}]`, env, frame)));
  return out;
}

function bctx(env: CompileEnv, scope: Scope, path: string): BindingContext {
  return {
    scope,
    formatters: env.formatters,
    format: env.format,
    missing: env.missing,
    diagnostics: env.diagnostics,
    path,
  };
}

function compileNode(node: ComponentNode, path: string, env: CompileEnv, frame: Frame): CompiledNode[] {
  env.checkAbort();
  if (frame.depth > env.limits.maxDepth)
    throw new ZynPDFError(
      "RESOURCE_LIMIT_EXCEEDED",
      `Maximum nesting depth (${env.limits.maxDepth}) exceeded`,
      { path },
    );

  if (node.repeat) {
    const { source, as = "item", indexAs = "index", limit, filter, empty } = node.repeat;
    const items = frame.scope.get(source);
    if (items === undefined || items === null) {
      if (env.missing === "error")
        throw new ZynPDFError("MISSING_DATA", `Repeat source "${source}" is missing`, {
          path: `${path}.repeat.source`,
          componentId: node.id,
        });
      if (env.missing === "warn")
        env.diagnostics.warn(
          "MISSING_DATA",
          `Repeat source "${source}" is missing`,
          `${path}.repeat.source`,
          node.id,
        );
    } else if (!Array.isArray(items)) {
      throw new ZynPDFError("TEMPLATE_BINDING", `Repeat source "${source}" must be an array`, {
        path: `${path}.repeat.source`,
        componentId: node.id,
      });
    }
    const list = Array.isArray(items) ? items : [];
    const cap = Math.min(limit ?? Infinity, env.limits.maxRepeat);
    if (list.length > env.limits.maxRepeat && (limit === undefined || limit > env.limits.maxRepeat))
      throw new ZynPDFError(
        "RESOURCE_LIMIT_EXCEEDED",
        `Repeat "${source}" has ${list.length} items; maximum is ${env.limits.maxRepeat}`,
        { path, componentId: node.id },
      );
    const rest: ComponentNode = { ...node, repeat: undefined };
    const out: CompiledNode[] = [];
    let count = 0;
    for (let i = 0; i < list.length && count < cap; i++) {
      const scope = frame.scope.child({ [as]: list[i], [indexAs]: i });
      if (filter && !evaluateCondition(filter, scope, `${path}.repeat.filter`)) continue;
      out.push(...compileNode(rest, path, env, { ...frame, scope, suffix: `${frame.suffix}#${i}` }));
      count++;
    }
    if (count === 0 && empty) return compileNode(empty, `${path}.repeat.empty`, env, frame);
    return out;
  }

  if (node.when && !evaluateCondition(node.when, frame.scope, `${path}.when`)) return [];

  if (node.type === "component") return expandComponent(node, path, env, frame);

  const def = env.registry.get(node.type);
  if (!def)
    throw new ZynPDFError(
      "UNKNOWN_COMPONENT",
      `Unknown component type "${node.type}". Registered: ${[...env.registry.keys(), "component"].join(", ")}`,
      { path: `${path}.type`, componentId: node.id },
    );
  if (++env.counter.nodes > env.limits.maxNodes)
    throw new ZynPDFError(
      "RESOURCE_LIMIT_EXCEEDED",
      `Maximum component count (${env.limits.maxNodes}) exceeded`,
      { path },
    );

  const id = node.id ?? `${node.type}@${path}`;
  const instanceId = id + frame.suffix;
  const props = validateProps(
    def,
    resolvePropTokens(
      bindValue(node.props ?? {}, bctx(env, frame.scope, `${path}.props`)),
      env.theme,
      `${path}.props`,
    ),
    path,
    id,
  );
  const layout = revalidate(
    layoutSchema,
    resolveTokens(
      {
        ...def.defaultLayout,
        ...(bindValue(node.layout ?? {}, bctx(env, frame.scope, `${path}.layout`)) as LayoutProps),
      },
      env.theme,
      `${path}.layout`,
    ),
    `${path}.layout`,
    id,
  );

  // Style precedence: engine defaults < theme < inherited < component defaults < named < inline < conditional.
  const layer = (s: Style | undefined, p: string) =>
    s &&
    revalidate(
      styleSchema,
      resolveTokens(bindValue(s, bctx(env, frame.scope, p)) as Style, env.theme, p),
      p,
      id,
    );
  let style = inheritStyle(frame.parentStyle, env.theme);
  const defStyle = typeof def.defaultStyle === "function" ? def.defaultStyle(props) : def.defaultStyle;
  style = applyStyle(style, resolveTokens(defStyle, env.theme, `${path}.style`), env.unit, `${path}.style`);
  for (const name of [node.styleName ?? []].flat()) {
    const named = env.styles[name];
    if (!named)
      throw new ZynPDFError("SCHEMA_VALIDATION", `Unknown style "${name}"`, {
        path: `${path}.styleName`,
        componentId: id,
      });
    style = applyStyle(style, layer(named, `styles.${name}`), env.unit, `styles.${name}`);
  }
  style = applyStyle(style, layer(node.style, `${path}.style`), env.unit, `${path}.style`);
  node.conditionalStyles?.forEach((cs, i) => {
    const p = `${path}.conditionalStyles[${i}]`;
    if (evaluateCondition(cs.when, frame.scope, `${p}.when`))
      style = applyStyle(style, layer(cs.style, `${p}.style`), env.unit, `${p}.style`);
  });

  if (node.children?.length && !def.acceptsChildren)
    throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", `"${node.type}" does not accept children`, {
      path: `${path}.children`,
      componentId: id,
    });
  const children = compileNodes(node.children, `${path}.children`, env, {
    ...frame,
    parentStyle: style,
    depth: frame.depth + 1,
  });

  return [
    {
      id,
      instanceId,
      type: node.type,
      sourcePath: path,
      props,
      layout,
      style,
      pagination: { ...def.defaultPagination, ...node.pagination },
      children,
      metadata: node.metadata,
    },
  ];
}

/** Bound values were not seen by the schema check, so validate them again once data is filled in. */
function revalidate<T>(schema: z.ZodType<T>, value: unknown, path: string, id: string): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => ({
    code: "SCHEMA_VALIDATION" as const,
    message: i.message,
    path: [path, ...i.path.map((s) => (typeof s === "number" ? `[${s}]` : `.${String(s)}`))].join(""),
    componentId: id,
    severity: "error" as const,
  }));
  throw new ZynPDFError("SCHEMA_VALIDATION", issues.map((i) => `${i.path}: ${i.message}`).join("; "), {
    componentId: id,
    issues,
  });
}

function validateProps(
  def: ComponentDefinition<unknown>,
  props: unknown,
  path: string,
  id: string,
): Record<string, unknown> {
  if (!def.props) return props as Record<string, unknown>;
  const r = (def.props as z.ZodType).safeParse(props);
  if (r.success) return r.data as Record<string, unknown>;
  const issues = r.error.issues.map((i) => ({
    code: "INVALID_COMPONENT_PROPERTY" as const,
    message: i.message,
    path: [`${path}.props`, ...i.path.map((s) => (typeof s === "number" ? `[${s}]` : `.${String(s)}`))]
      .join("")
      .replace(/\.\[/g, "["),
    componentId: id,
    severity: "error" as const,
  }));
  throw new ZynPDFError(
    "INVALID_COMPONENT_PROPERTY",
    `Invalid props for "${def.type}": ${issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
    { componentId: id, issues },
  );
}

function expandComponent(node: ComponentNode, path: string, env: CompileEnv, frame: Frame): CompiledNode[] {
  const props = (node.props ?? {}) as { name?: unknown; parameters?: unknown };
  const name = props.name;
  if (typeof name !== "string")
    throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", "Component reference needs props.name", {
      path: `${path}.props.name`,
      componentId: node.id,
    });
  const def = Object.hasOwn(env.localComponents, name)
    ? env.localComponents[name]
    : env.globalComponents.get(name);
  if (!def)
    throw new ZynPDFError("UNKNOWN_COMPONENT", `Unknown reusable component "${name}"`, {
      path: `${path}.props.name`,
      componentId: node.id,
    });
  if (frame.components.includes(name))
    throw new ZynPDFError(
      "CIRCULAR_REFERENCE",
      `Circular component reference: ${[...frame.components, name].join(" → ")}`,
      { path, componentId: node.id },
    );
  const params = bindValue(
    props.parameters ?? {},
    bctx(env, frame.scope, `${path}.props.parameters`),
  ) as Record<string, unknown>;
  const scope = frame.scope.child({ params: { ...def.parameters, ...params } });
  // Wrapper fields (id, layout, style…) on the reference override the component body's.
  const body: ComponentNode = {
    ...def.body,
    ...(node.id && { id: node.id }),
    layout: { ...def.body.layout, ...node.layout },
    style: { ...def.body.style, ...node.style },
    ...(node.pagination && { pagination: { ...def.body.pagination, ...node.pagination } }),
  };
  return compileNode(body, `${path}>components.${name}.body`, env, {
    ...frame,
    scope,
    components: [...frame.components, name],
    depth: frame.depth + 1,
  });
}
