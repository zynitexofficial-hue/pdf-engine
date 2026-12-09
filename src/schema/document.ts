import { z } from "zod";

export const SCHEMA_VERSIONS = ["1.0"] as const;

const length = z.union([z.number(), z.string()]);
const edges = z.union([
  length,
  z.tuple([length, length]),
  z.tuple([length, length, length, length]),
  z.object({ top: length, right: length, bottom: length, left: length }).partial().strict(),
]);

export type Condition =
  | { field: string; operator: ConditionOperator; value?: unknown }
  | { and: Condition[] }
  | { or: Condition[] }
  | { not: Condition };

export const CONDITION_OPERATORS = [
  "eq",
  "ne",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "startsWith",
  "endsWith",
  "in",
  "notIn",
  "exists",
  "empty",
  "notEmpty",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z
      .object({
        field: z.string().min(1),
        operator: z.enum(CONDITION_OPERATORS),
        value: z.unknown().optional(),
      })
      .strict(),
    z.object({ and: z.array(conditionSchema).min(1) }).strict(),
    z.object({ or: z.array(conditionSchema).min(1) }).strict(),
    z.object({ not: conditionSchema }).strict(),
  ]),
);

const color = z.string();
const borderStyle = z.enum(["solid", "dashed", "dotted"]);

export const styleSchema = z
  .object({
    fontFamily: z.string(),
    fontSize: z.union([z.number().positive(), z.string()]),
    fontWeight: z.union([z.number().int().min(100).max(900), z.enum(["normal", "bold"])]),
    fontStyle: z.enum(["normal", "italic"]),
    color,
    backgroundColor: color,
    opacity: z.union([z.number().min(0).max(1), z.string()]),
    textAlign: z.enum(["left", "center", "right", "justify"]),
    lineHeight: z.union([z.number().positive(), z.string()]),
    letterSpacing: z.union([z.number(), z.string()]),
    wordSpacing: z.union([z.number(), z.string()]),
    textIndent: length,
    underline: z.boolean(),
    strike: z.boolean(),
    borderWidth: length,
    borderColor: color,
    borderStyle,
    borderRadius: length,
    borderTopWidth: length,
    borderRightWidth: length,
    borderBottomWidth: length,
    borderLeftWidth: length,
    borderTopColor: color,
    borderRightColor: color,
    borderBottomColor: color,
    borderLeftColor: color,
  })
  .partial()
  .strict();
export type Style = z.infer<typeof styleSchema>;

const align = z.enum(["start", "center", "end", "stretch"]);
export const layoutSchema = z
  .object({
    width: length,
    height: length,
    minWidth: length,
    maxWidth: length,
    minHeight: length,
    maxHeight: length,
    flex: z.number().nonnegative(),
    margin: edges,
    marginTop: length,
    marginRight: length,
    marginBottom: length,
    marginLeft: length,
    padding: edges,
    paddingTop: length,
    paddingRight: length,
    paddingBottom: length,
    paddingLeft: length,
    gap: length,
    alignItems: align,
    alignSelf: align,
    justifyContent: z.enum(["start", "center", "end", "space-between", "space-around", "space-evenly"]),
    position: z.enum(["flow", "absolute"]),
    anchor: z.enum(["page", "content", "parent"]),
    x: length,
    y: length,
    zIndex: z.number().int(),
  })
  .partial()
  .strict();
export type LayoutProps = z.infer<typeof layoutSchema>;

export const paginationSchema = z
  .object({
    keepTogether: z.boolean(),
    keepWithNext: z.boolean(),
    breakBefore: z.boolean(),
    breakAfter: z.boolean(),
    allowSplit: z.boolean(),
    minLinesBeforeBreak: z.number().int().min(1),
    minLinesAfterBreak: z.number().int().min(1),
    overflow: z.enum(["paginate", "clip", "error"]),
  })
  .partial()
  .strict();
export type PaginationProps = z.infer<typeof paginationSchema>;

export interface RepeatSpec {
  source: string;
  as?: string;
  indexAs?: string;
  limit?: number;
  filter?: Condition;
  empty?: ComponentNode;
}

export interface ComponentNode {
  id?: string;
  type: string;
  props?: Record<string, unknown>;
  layout?: LayoutProps;
  style?: Style;
  styleName?: string | string[];
  conditionalStyles?: { when: Condition; style: Style }[];
  pagination?: PaginationProps;
  when?: Condition;
  repeat?: RepeatSpec;
  children?: ComponentNode[];
  metadata?: Record<string, unknown>;
}

export const nodeSchema: z.ZodType<ComponentNode> = z.lazy(() =>
  z
    .object({
      id: z
        .string()
        .regex(/^[A-Za-z0-9_\-:.]+$/, "id may contain letters, digits, _ - : . only")
        .optional(),
      type: z.string().min(1),
      props: z.record(z.string(), z.unknown()).optional(),
      layout: layoutSchema.optional(),
      style: styleSchema.optional(),
      styleName: z.union([z.string(), z.array(z.string())]).optional(),
      conditionalStyles: z.array(z.object({ when: conditionSchema, style: styleSchema }).strict()).optional(),
      pagination: paginationSchema.optional(),
      when: conditionSchema.optional(),
      repeat: z
        .object({
          source: z.string().min(1),
          as: z
            .string()
            .regex(/^[A-Za-z_$][\w$]*$/)
            .optional(),
          indexAs: z
            .string()
            .regex(/^[A-Za-z_$][\w$]*$/)
            .optional(),
          limit: z.number().int().positive().optional(),
          filter: conditionSchema.optional(),
          empty: nodeSchema.optional(),
        })
        .strict()
        .optional(),
      children: z.array(nodeSchema).optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
    })
    .strict(),
);

export const themeSchema = z
  .object({
    extends: z.string(),
    colors: z.record(z.string(), z.string()),
    typography: z
      .object({
        fontFamily: z.string(),
        fontSize: z.number().positive(),
        lineHeight: z.number().positive(),
        color: z.string(),
      })
      .partial()
      .strict(),
    spacing: z.record(z.string(), z.union([z.number(), z.string()])),
    tokens: z.record(z.string(), z.union([z.number(), z.string()])),
  })
  .partial()
  .strict();
export type Theme = z.infer<typeof themeSchema>;

const fontSource = z.string();
export const fontFamilySchema = z
  .object({ normal: fontSource, bold: fontSource, italic: fontSource, boldItalic: fontSource })
  .partial({ bold: true, italic: true, boldItalic: true })
  .strict();

const pageSize = z.union([
  z.string(),
  z.object({ width: length, height: z.union([length, z.literal("auto")]) }).strict(),
]);

export const documentSchema = z
  .object({
    schemaVersion: z.string(),
    metadata: z
      .object({
        title: z.string(),
        author: z.string(),
        subject: z.string(),
        keywords: z.array(z.string()),
        creator: z.string(),
      })
      .partial()
      .strict()
      .optional(),
    document: z
      .object({
        mode: z.enum(["paged", "receipt"]),
        pageSize,
        orientation: z.enum(["portrait", "landscape"]),
        unit: z.enum(["pt", "mm", "cm", "in", "px"]),
        margin: edges,
        maxHeight: length,
        locale: z.string(),
        timezone: z.string(),
        headerGap: length,
        footerGap: length,
      })
      .partial()
      .strict()
      .optional(),
    theme: z.union([z.string(), themeSchema]).optional(),
    fonts: z.record(z.string(), fontFamilySchema).optional(),
    assets: z
      .record(
        z.string().regex(/^[\w.-]+$/),
        z.object({ type: z.enum(["image", "svg"]).optional(), source: z.string().min(1) }).strict(),
      )
      .optional(),
    styles: z.record(z.string(), styleSchema).optional(),
    components: z
      .record(
        z.string(),
        z.object({ parameters: z.record(z.string(), z.unknown()).optional(), body: nodeSchema }).strict(),
      )
      .optional(),
    variables: z.record(z.string(), z.unknown()).optional(),
    background: z.array(nodeSchema).optional(),
    header: z.array(nodeSchema).optional(),
    body: z.array(nodeSchema).optional(),
    footer: z.array(nodeSchema).optional(),
    overlay: z.array(nodeSchema).optional(),
  })
  .strict();

export type DocumentTemplate = z.infer<typeof documentSchema>;
export type FontFamilySources = z.infer<typeof fontFamilySchema>;
