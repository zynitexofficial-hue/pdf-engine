import { z } from "zod";
import type { Readable } from "node:stream";
import { AssetContext, loadTrustedSource, type AssetLimits, type AssetSource } from "../assets/assets.js";
import { compileNodes, type JsonComponent, type Limits } from "../compiler/compile.js";
import { BUILTIN_FORMATTERS, type Formatter } from "../compiler/formatters.js";
import { Scope } from "../compiler/path.js";
import type { MissingValuePolicy } from "../compiler/bindings.js";
import { BUILTIN_COMPONENTS, RESERVED_TYPES } from "../components/registry.js";
import type { Block, CompiledNode, ComponentDefinition, LayoutContext } from "../components/types.js";
import { Diagnostics, ZynPDFError, type Diagnostic } from "../errors/index.js";
import { FontContext, loadFontSource, type FontFamily } from "../fonts/fonts.js";
import { absolutize, edgesOf, layoutBox } from "../layout/box.js";
import { paginate, type PageVars } from "../layout/paginate.js";
import type { RenderPlan } from "../layout/plan.js";
import { renderPlan, type RenderOptions } from "../renderer/pdfkit.js";
import {
  documentSchema,
  nodeSchema,
  SCHEMA_VERSIONS,
  themeSchema,
  type ComponentNode,
  type DocumentTemplate,
  type Theme,
} from "../schema/document.js";
import { baseStyle, DEFAULT_THEME, mergeTheme, type ResolvedTheme } from "../styles/resolve.js";
import { toEdges, toPt, type Unit } from "../units/index.js";
import { toInspection, type Inspection } from "./inspect.js";
import { PAGE_SIZES } from "./page-sizes.js";
import { makeResult, type GenerateResult } from "./result.js";

export interface EngineLimits extends Limits, AssetLimits {
  maxPages: number;
  maxOutputBytes: number;
  timeoutMs: number;
}

export interface EngineConfig {
  /** Warnings become errors. Default true. */
  strict?: boolean;
  locale?: string;
  timezone?: string;
  /** What to do when a binding has no data. Default "error". */
  missingValue?: MissingValuePolicy;
  limits?: Partial<EngineLimits>;
  /** Compress PDF streams. Default true. */
  compress?: boolean;
}

export interface GenerateOptions {
  debug?: RenderOptions["debug"];
  /** Attach layout inspection to the result. */
  includeLayout?: boolean;
  signal?: AbortSignal;
}

export interface GenerateInput {
  template: DocumentTemplate | string;
  data?: Record<string, unknown>;
  options?: GenerateOptions;
}

export interface StreamResult {
  stream: Readable;
  pageCount: number;
  warnings: Diagnostic[];
}

export const DEFAULT_LIMITS: EngineLimits = {
  maxDepth: 64,
  maxNodes: 100_000,
  maxRepeat: 20_000,
  maxPages: 2_000,
  maxOutputBytes: 200 * 1024 * 1024,
  maxAssets: 200,
  maxAssetBytes: 20 * 1024 * 1024,
  maxImagePixels: 40_000_000,
  timeoutMs: 60_000,
};

const PDF_MAX_DIM = 14_400; // PDF user-space limit in points

export class Engine {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly components = new Map<string, ComponentDefinition<any>>(
    BUILTIN_COMPONENTS.map((c) => [c.type, c]),
  );
  private readonly jsonComponents = new Map<string, JsonComponent>();
  private readonly formatters = new Map<string, Formatter>(Object.entries(BUILTIN_FORMATTERS));
  private readonly themes = new Map<string, Theme>();
  private readonly templates = new Map<string, DocumentTemplate>();
  private readonly fonts = new Map<string, Partial<Record<keyof FontFamily, Buffer>>>();
  private readonly assets = new Map<string, Buffer>();
  private readonly config: Required<Omit<EngineConfig, "limits">> & { limits: EngineLimits };
  private disposed = false;

  constructor(config: EngineConfig = {}) {
    this.config = {
      strict: config.strict ?? true,
      locale: config.locale ?? "en-US",
      timezone: config.timezone ?? "UTC",
      missingValue: config.missingValue ?? "error",
      compress: config.compress ?? true,
      limits: { ...DEFAULT_LIMITS, ...config.limits },
    };
  }

  // ---------- registration ----------

  /** Register a font family from trusted code. Sources: file path, Buffer/Uint8Array or data: URL. */
  registerFont(name: string, family: FontFamily): this {
    this.alive();
    const loaded: Partial<Record<keyof FontFamily, Buffer>> = {};
    for (const [k, v] of Object.entries(family))
      if (v !== undefined) loaded[k as keyof FontFamily] = loadFontSource(v, true);
    if (!loaded.normal) throw new ZynPDFError("FONT_ERROR", `Font "${name}" needs a "normal" variant`);
    this.fonts.set(name, loaded);
    return this;
  }

  /** Register an image or SVG from trusted code (file path, bytes or data: URL); templates use `asset://name`. */
  registerAsset(name: string, source: AssetSource): this {
    this.alive();
    if (!/^[\w.-]+$/.test(name)) throw new ZynPDFError("ASSET_ERROR", `Invalid asset name "${name}"`);
    const bytes = loadTrustedSource(source, name);
    // Validate format, size and SVG safety up front.
    new AssetContext(new Map([[name, bytes]]), {}, this.config.limits).resolve(
      `asset://${name}`,
      `assets.${name}`,
    );
    this.assets.set(name, bytes);
    return this;
  }

  registerTheme(name: string, theme: Theme): this {
    this.alive();
    this.themes.set(name, this.parse(themeSchema, theme, "theme"));
    return this;
  }

  registerTemplate(name: string, template: DocumentTemplate): this {
    this.alive();
    this.templates.set(name, this.validateRoot(template));
    return this;
  }

  /** Register a code component (trusted) or a reusable JSON component `{ type, template: { parameters?, body } }`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerComponent(component: ComponentDefinition<any> | { type: string; template: JsonComponent }): this {
    this.alive();
    if (!/^[A-Za-z][\w-]*$/.test(component.type) || RESERVED_TYPES.has(component.type))
      throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", `Invalid component type name "${component.type}"`);
    if (!("template" in component)) this.components.set(component.type, component);
    else {
      this.parse(nodeSchema, component.template.body, `components.${component.type}.body`);
      this.jsonComponents.set(component.type, component.template);
    }
    return this;
  }

  registerFormatter(name: string, formatter: Formatter): this {
    this.alive();
    if (!/^[A-Za-z][\w]*$/.test(name))
      throw new ZynPDFError("INVALID_COMPONENT_PROPERTY", `Invalid formatter name "${name}"`);
    this.formatters.set(name, formatter);
    return this;
  }

  // ---------- schema ----------

  getSupportedSchemaVersions(): string[] {
    return [...SCHEMA_VERSIONS];
  }

  /** JSON Schema (draft 2020-12) for documents, plus per-component `props` schemas. */
  getSchema(): Record<string, unknown> {
    const props: Record<string, unknown> = {};
    for (const [type, c] of this.components)
      if (c.props)
        props[type] = z.toJSONSchema(c.props as z.ZodType, { io: "input", unrepresentable: "any" });
    return {
      ...z.toJSONSchema(documentSchema, { io: "input", unrepresentable: "any" }),
      "x-zynpdf-component-props": props,
    };
  }

  migrateTemplate(template: DocumentTemplate, targetVersion = "1.0"): DocumentTemplate {
    if (!(SCHEMA_VERSIONS as readonly string[]).includes(targetVersion))
      throw new ZynPDFError(
        "UNSUPPORTED_SCHEMA_VERSION",
        `Unsupported target schema version "${targetVersion}"`,
      );
    const t = this.validateRoot(template);
    return structuredClone({ ...t, schemaVersion: targetVersion });
  }

  // ---------- document operations ----------

  /** Validate template (and data, by compiling and laying out) without producing a PDF. */
  validate(
    template: DocumentTemplate | string,
    data?: Record<string, unknown>,
  ): { valid: boolean; errors: Diagnostic[]; warnings: Diagnostic[] } {
    try {
      const { warnings } = this.buildPlan({ template, data });
      return { valid: true, errors: [], warnings };
    } catch (e) {
      if (e instanceof ZynPDFError) return { valid: false, errors: e.issues, warnings: [] };
      throw e;
    }
  }

  /** Compile the body: bindings, conditions, repetition, components and styles resolved. */
  compile(template: DocumentTemplate | string, data?: Record<string, unknown>): CompiledNode[] {
    return this.prepare({ template, data }).compileRegion("body");
  }

  /** Layout only: the renderer-independent render plan. */
  layout(input: GenerateInput): RenderPlan & { warnings: Diagnostic[] } {
    const { plan, warnings } = this.buildPlan(input);
    return { ...plan, warnings };
  }

  inspect(input: GenerateInput): Inspection {
    const { plan, warnings } = this.buildPlan(input);
    return toInspection(plan, warnings);
  }

  async generate(input: GenerateInput): Promise<GenerateResult> {
    const started = performance.now();
    const built = this.buildPlan(input);
    const doc = renderPlan(built.plan, built.render);
    const bytes = await collect(doc, this.config.limits.maxOutputBytes, input.options?.signal);
    return makeResult(bytes, {
      pageCount: built.plan.pages.length,
      durationMs: Math.round(performance.now() - started),
      schemaVersion: built.schemaVersion,
      warnings: built.warnings,
      ...(input.options?.includeLayout && { layout: toInspection(built.plan, built.warnings) }),
    });
  }

  /** Layout happens up front; PDF bytes are then produced incrementally as the stream is read. */
  generateStream(input: GenerateInput): StreamResult {
    const built = this.buildPlan(input);
    const doc = renderPlan(built.plan, built.render);
    doc.end();
    return { stream: doc, pageCount: built.plan.pages.length, warnings: built.warnings };
  }

  dispose(): void {
    this.disposed = true;
    for (const m of [
      this.components,
      this.jsonComponents,
      this.formatters,
      this.themes,
      this.templates,
      this.fonts,
    ])
      m.clear();
  }

  // ---------- pipeline ----------

  private alive() {
    if (this.disposed) throw new ZynPDFError("RENDER_ERROR", "Engine has been disposed");
  }

  private parse<T>(schema: z.ZodType<T>, value: unknown, base: string): T {
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    const issues = r.error.issues.map((i) => ({
      code: "SCHEMA_VALIDATION" as const,
      message: i.message,
      path: [base, ...i.path.map((s) => (typeof s === "number" ? `[${s}]` : `.${String(s)}`))]
        .join("")
        .replace(/^\./, ""),
      severity: "error" as const,
    }));
    throw new ZynPDFError(
      "SCHEMA_VALIDATION",
      `Invalid document: ${issues
        .slice(0, 5)
        .map((i) => `${i.path || "(root)"}: ${i.message}`)
        .join("; ")}${issues.length > 5 ? ` (+${issues.length - 5} more)` : ""}`,
      { issues },
    );
  }

  private validateRoot(template: unknown): DocumentTemplate {
    const v = (template as { schemaVersion?: unknown } | null)?.schemaVersion;
    if (typeof v === "string" && !(SCHEMA_VERSIONS as readonly string[]).includes(v))
      throw new ZynPDFError(
        "UNSUPPORTED_SCHEMA_VERSION",
        `Unsupported schemaVersion "${v}". Supported: ${SCHEMA_VERSIONS.join(", ")}`,
        { path: "schemaVersion" },
      );
    return this.parse(documentSchema, template, "");
  }

  private resolveTheme(t: DocumentTemplate["theme"], seen: string[] = []): ResolvedTheme {
    if (t === undefined) return DEFAULT_THEME;
    const obj = typeof t === "string" ? this.themes.get(t) : t;
    if (!obj) throw new ZynPDFError("SCHEMA_VALIDATION", `Unknown theme "${t}"`, { path: "theme" });
    if (obj.extends && seen.includes(obj.extends))
      throw new ZynPDFError(
        "CIRCULAR_REFERENCE",
        `Circular theme inheritance: ${[...seen, obj.extends].join(" → ")}`,
        { path: "theme" },
      );
    const base = obj.extends ? this.resolveTheme(obj.extends, [...seen, obj.extends]) : DEFAULT_THEME;
    return mergeTheme(base, obj);
  }

  private prepare(input: GenerateInput) {
    this.alive();
    const { limits } = this.config;
    const signal = input.options?.signal;
    const deadline = Date.now() + limits.timeoutMs;
    const checkAbort = () => {
      if (signal?.aborted) throw new ZynPDFError("CANCELLED", "Generation was cancelled");
      if (Date.now() > deadline)
        throw new ZynPDFError(
          "RESOURCE_LIMIT_EXCEEDED",
          `Generation exceeded the ${limits.timeoutMs}ms timeout`,
        );
    };
    checkAbort();
    let template: DocumentTemplate;
    if (typeof input.template === "string") {
      const t = this.templates.get(input.template);
      if (!t) throw new ZynPDFError("UNKNOWN_TEMPLATE", `Unknown template "${input.template}"`);
      template = t;
    } else template = this.validateRoot(input.template);
    const data = input.data ?? {};
    if (typeof data !== "object" || data === null || Array.isArray(data))
      throw new ZynPDFError("SCHEMA_VALIDATION", "data must be an object");

    const d = template.document ?? {};
    const strict = this.config.strict;
    const diagnostics = new Diagnostics(strict);
    const unit: Unit = d.unit ?? "pt";
    const theme = this.resolveTheme(template.theme);

    const fonts = new Map(this.fonts);
    for (const [name, fam] of Object.entries(template.fonts ?? {})) {
      const loaded: Partial<Record<keyof FontFamily, Buffer>> = {};
      for (const [k, v] of Object.entries(fam))
        if (v) loaded[k as keyof FontFamily] = loadFontSource(v, false, `fonts.${name}.${k}`);
      fonts.set(name, loaded);
    }
    const fontCtx = new FontContext(fonts, diagnostics);
    const assetCtx = new AssetContext(this.assets, template.assets ?? {}, limits);

    const env = {
      registry: this.components,
      formatters: this.formatters,
      localComponents: template.components ?? {},
      globalComponents: this.jsonComponents,
      styles: template.styles ?? {},
      theme,
      unit,
      format: { locale: d.locale ?? this.config.locale, timezone: d.timezone ?? this.config.timezone },
      missing: this.config.missingValue,
      diagnostics,
      limits,
      checkAbort,
      counter: { nodes: 0 },
    };
    const root = new Scope({ variables: template.variables ?? {} }).child(data);
    const rootStyle = baseStyle(theme);
    const compileRegion = (
      key: "body" | "header" | "footer" | "background" | "overlay",
      scope: Scope = root,
    ) =>
      // Page regions are rebuilt for every page, so each build gets its own node budget.
      compileNodes(
        template[key] as ComponentNode[] | undefined,
        key,
        key === "body" ? env : { ...env, counter: { nodes: 0 } },
        {
          scope,
          parentStyle: rootStyle,
          depth: 0,
          suffix: "",
          components: [],
        },
      );

    return { template, diagnostics, unit, fontCtx, assetCtx, compileRegion, root, checkAbort, strict };
  }

  private buildPlan(input: GenerateInput) {
    const prep = this.prepare(input);
    const { template, diagnostics, unit, fontCtx, assetCtx, compileRegion, root, checkAbort } = prep;
    const d = template.document ?? {};
    const receipt = d.mode === "receipt";

    // Page geometry
    let width: number;
    let height: number | "auto";
    if (typeof d.pageSize === "object") {
      width = toPt(d.pageSize.width, unit, "document.pageSize.width");
      height =
        d.pageSize.height === "auto" ? "auto" : toPt(d.pageSize.height, unit, "document.pageSize.height");
    } else {
      const key = (d.pageSize ?? (receipt ? "RECEIPT80" : "A4")).toUpperCase().replace(/[\s_-]/g, "");
      const size = PAGE_SIZES[key];
      if (!size)
        throw new ZynPDFError(
          "SCHEMA_VALIDATION",
          `Unknown page size "${d.pageSize}". Known: ${Object.keys(PAGE_SIZES).join(", ")}`,
          { path: "document.pageSize" },
        );
      [width, height] = size[1] === 0 ? [size[0], "auto"] : size;
    }
    if (d.orientation === "landscape" && height !== "auto") [width, height] = [height, width];
    const continuous = height === "auto";
    if (receipt && !continuous)
      throw new ZynPDFError("SCHEMA_VALIDATION", 'Receipt mode needs pageSize height "auto"', {
        path: "document.pageSize",
      });
    const maxHeight = d.maxHeight !== undefined ? toPt(d.maxHeight, unit, "document.maxHeight") : PDF_MAX_DIM;
    if (width <= 0 || width > PDF_MAX_DIM || (height !== "auto" && (height <= 0 || height > PDF_MAX_DIM)))
      throw new ZynPDFError("SCHEMA_VALIDATION", `Page size must be between 1 and ${PDF_MAX_DIM}pt`, {
        path: "document.pageSize",
      });
    const margin = toEdges(
      d.margin ?? (continuous ? "3mm" : 32),
      d.margin === undefined ? "pt" : unit, // defaults are points, whatever document.unit is
      "document.margin",
    );
    const contentWidth = width - margin.left - margin.right;
    if (contentWidth <= 0)
      throw new ZynPDFError("LAYOUT_ERROR", "Margins leave no content width", { path: "document.margin" });

    const ctx: LayoutContext = {
      fonts: fontCtx,
      assets: assetCtx,
      unit,
      diagnostics,
      registry: this.components,
      checkAbort,
      edges: (node, key) => edgesOf(node, key, ctx),
      layoutChild: (node, availWidth, opts) => {
        const def = this.components.get(node.type)!;
        const shrink =
          def.shrinkToFit &&
          opts?.width === undefined &&
          node.layout.width === undefined &&
          node.layout.flex === undefined;
        const o = shrink ? { ...opts, intrinsic: def.intrinsicWidth?.(node, ctx) ?? 0 } : opts;
        return layoutBox(node, ctx, availWidth, (box) => def.layout(node, ctx, box), o);
      },
    };

    const body: Block[] = compileRegion("body").map((n) => {
      if (n.layout.position !== "absolute") return ctx.layoutChild(n, contentWidth);
      return absolutize(ctx.layoutChild(n, n.layout.anchor === "page" ? width : contentWidth), ctx);
    });
    const regionsFor = (page: PageVars) => {
      const scope = root.child({ page });
      return {
        header: compileRegion("header", scope),
        footer: compileRegion("footer", scope),
        background: compileRegion("background", scope),
        overlay: compileRegion("overlay", scope),
      };
    };
    const plan = paginate(body, regionsFor, ctx, {
      width,
      height: height === "auto" ? 0 : height,
      margin,
      headerGap: d.headerGap !== undefined ? toPt(d.headerGap, unit, "document.headerGap") : 8,
      footerGap: d.footerGap !== undefined ? toPt(d.footerGap, unit, "document.footerGap") : 8,
      continuous,
      maxHeight,
      maxPages: this.config.limits.maxPages,
    });

    const m = template.metadata ?? {};
    const render: RenderOptions = {
      info: {
        Title: m.title,
        Author: m.author,
        Subject: m.subject,
        Keywords: m.keywords?.join(", "),
        Creator: m.creator ?? "ZynPDF",
        Producer: "ZynPDF (PDFKit)",
      },
      fonts: fontCtx.custom,
      compress: this.config.compress,
      debug: input.options?.debug,
    };
    return { plan, warnings: diagnostics.warnings, render, schemaVersion: template.schemaVersion };
  }
}

function collect(doc: Readable & { end(): void }, maxBytes: number, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onAbort = () => {
      doc.destroy();
      reject(new ZynPDFError("CANCELLED", "Generation was cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    doc.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) {
        doc.destroy();
        reject(new ZynPDFError("RESOURCE_LIMIT_EXCEEDED", `Output exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(c);
    });
    doc.on("end", () => {
      signal?.removeEventListener("abort", onAbort);
      resolve(Buffer.concat(chunks));
    });
    doc.on("error", (e) => reject(new ZynPDFError("RENDER_ERROR", (e as Error).message)));
    doc.end();
  });
}

export function createEngine(config?: EngineConfig): Engine {
  return new Engine(config);
}

/** One-shot convenience: `createPDF(template, { data, ...engineConfig })`. */
export function createPDF(
  template: DocumentTemplate,
  options: EngineConfig & GenerateOptions & { data?: Record<string, unknown> } = {},
): Promise<GenerateResult> {
  const { data, debug, includeLayout, signal, ...config } = options;
  return new Engine(config).generate({ template, data, options: { debug, includeLayout, signal } });
}
