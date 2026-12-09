export { createEngine, createPDF, Engine, DEFAULT_LIMITS } from "./engine/engine.js";
export type {
  EngineConfig,
  EngineLimits,
  GenerateInput,
  GenerateOptions,
  StreamResult,
} from "./engine/engine.js";
export type { GenerateResult } from "./engine/result.js";
export type { Inspection, InspectedRegion } from "./engine/inspect.js";
export { findRegions, regionsAt } from "./engine/lookup.js";
export { ZynPDFError } from "./errors/index.js";
export type { Diagnostic, ErrorCode } from "./errors/index.js";
export type {
  ComponentNode,
  Condition,
  DocumentTemplate,
  LayoutProps,
  PaginationProps,
  Style,
  Theme,
} from "./schema/document.js";
export type { Block, CompiledNode, ComponentDefinition, Content, LayoutContext } from "./components/types.js";
export type { Painter } from "./layout/painter.js";
export type { DrawOp, PlanPage, Region, RenderPlan } from "./layout/plan.js";
export type { Formatter, FormatContext } from "./compiler/formatters.js";
export type { FontFamily, FontSource } from "./fonts/fonts.js";
export type { ResolvedStyle } from "./styles/resolve.js";
export type { JsonComponent } from "./compiler/compile.js";
