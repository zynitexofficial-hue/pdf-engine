import { z } from "zod";

// ───────────────────────────── Types ─────────────────────────────
// All lengths are points (1/72 inch); use `mm()` to convert. Any string marked "template" may
// contain `{{path | formatter:arg}}` placeholders.

/** "#rgb", "#rrggbb" or a colour name like "red". */
export type Color = string;
/** A column width: points, a percentage of the available width, or "*" to share what is left. */
export type Width = number | "*" | `${number}%`;
export type Align = "left" | "center" | "right";
/** Font bytes or a file path, data: URL or http(s) URL. */
export type Binary = string | Uint8Array;

export interface TextStyle {
  /** A standard font (Helvetica, Times, Courier) or a name from `fonts`. */
  font?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  color?: Color;
  align?: Align | "justify";
  /** Extra space between lines. */
  lineGap?: number;
  characterSpacing?: number;
  underline?: boolean;
  strike?: boolean;
  opacity?: number;
}

export interface BoxStyle {
  backgroundColor?: Color;
  borderColor?: Color;
  borderWidth?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
}

export type Style = TextStyle & BoxStyle;

/** Props every block accepts. */
export interface Common {
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  /** Name(s) from the document's `styles`. */
  style?: string | string[];
  /** Render only when true: "path", "!path", or "path == value" (also != > < >= <=). */
  showIf?: string;
  pageBreak?: "before" | "after";
  /** Draw at this point on the current page instead of in the flow. */
  absolutePosition?: { x: number; y: number };
}

export interface TextBlock extends TextStyle, BoxStyle, Common {
  type: "text";
  /** Template. */
  text: string;
  link?: string;
}

export interface ImageBlock extends Common {
  type: "image";
  /** Template: data: URL, file path or http(s) URL. PNG or JPEG. */
  src: string;
  width?: number;
  height?: number;
  fit?: "contain" | "cover" | "stretch";
  align?: Align;
  /** Draw a grey picture icon when src is empty or fails to load (default true). False makes a failure an error. */
  placeholder?: boolean;
}

export interface SvgBlock extends Common {
  type: "svg";
  /** Template: SVG markup. */
  svg: string;
  width?: number;
  height?: number;
  align?: Align;
}

export interface QrBlock extends Common {
  type: "qr";
  /** Template. */
  value: string;
  size?: number;
  color?: Color;
  errorCorrection?: "L" | "M" | "Q" | "H";
  align?: Align;
}

export interface BarcodeBlock extends Common {
  type: "barcode";
  /** Template. */
  value: string;
  /** Any bwip-js symbology: "code128" (default), "ean13", "code39", "datamatrix"… */
  format?: string;
  width?: number;
  height?: number;
  showText?: boolean;
  align?: Align;
}

export interface LineBlock extends Common {
  type: "line";
  lineWidth?: number;
  color?: Color;
  /** [dash, gap] */
  dash?: number[];
  /** Defaults to the full available width. */
  width?: number;
}

export interface RectBlock extends Common {
  type: "rect";
  width?: number;
  height: number;
  fillColor?: Color;
  borderColor?: Color;
  borderWidth?: number;
  radius?: number;
}

export interface SpacerBlock extends Common {
  type: "spacer";
  height: number;
}

export interface PageBreakBlock {
  type: "pageBreak";
  showIf?: string;
}

export interface KeyValue {
  /** Template. */
  key: string;
  /** Template. */
  value: string;
  showIf?: string;
}

export interface KeyValueGridBlock extends TextStyle, Common {
  type: "keyValueGrid";
  columns: KeyValue[][];
  columnWidths?: Width[];
  columnGap?: number;
  keyWidth?: number;
  /** Text after each key, e.g. ":". */
  separator?: string;
  rowGap?: number;
  keyTextStyle?: Style;
  valueTextStyle?: Style;
}

export interface CellStyle extends Style {
  /** Same as backgroundColor. */
  fillColor?: Color;
}

export interface Cell extends CellStyle {
  /** Template. */
  text?: string;
  colSpan?: number;
  /** Blocks to draw in the cell instead of text. */
  blocks?: Block[];
}

/** A row: cells, or a row repeated once per item of a data array. */
export type Row =
  | (string | Cell)[]
  | {
      isIterable: boolean;
      /** Data path of the array to repeat this row for; each item's fields become placeholders. */
      iterableKey: string;
      content: (string | Cell)[];
      showIf?: string;
    };

export interface TableBlock extends TextStyle, Common {
  type: "table";
  widths: Width[];
  /** Number of leading rows that form the table header. */
  headerRows?: number;
  /** Repeat the header rows at the top of each page when the table continues there (default true). */
  repeatHeader?: boolean;
  body: Row[];
  /** Style for every cell, overridden by rowStyles and the cell's own props. */
  defaultCell?: CellStyle;
  layout?: {
    border?: "all" | "horizontal" | "outer" | "none";
    lineWidth?: number;
    hLineColor?: Color;
    vLineColor?: Color;
    /** Style per row index, counted after repeating rows are expanded. */
    rowStyles?: Record<number, CellStyle>;
    /** Fill for every other row after the header. */
    zebraColor?: Color;
  };
}

export interface ColumnsBlock extends TextStyle, Common {
  type: "columns";
  /** Defaults to "*" for every column. */
  widths?: Width[];
  columnGap?: number;
  /** spaceBetween spreads leftover space between fixed-width columns. */
  mode?: "normal" | "spaceBetween";
  columns: Block[][];
}

export interface StackBlock extends TextStyle, BoxStyle, Common {
  type: "stack";
  blocks: Block[];
}

export interface RepeatBlock extends Common {
  type: "repeat";
  /** Data path of the array; each item's fields become placeholders. */
  iterableKey: string;
  blocks: Block[];
}

export interface Signatory {
  /** Template: signature image (data: URL, http(s) URL or file). Omit to leave space to sign by hand. */
  image?: string;
  /** Template: printed under the line in bold, e.g. "{{employee.name}}". */
  name?: string;
  /** Template: e.g. "Authorised Signatory". */
  title?: string;
  /** Template: e.g. "Date: {{date}}". */
  date?: string;
}

/**
 * Signature lines: space or an image to sign in, a line, then name, title and date. By default it is
 * pinned to the bottom of the page's content area, just above the footer, as signature blocks usually are.
 */
export interface SignatureBlock extends Omit<TextStyle, "align">, Common {
  type: "signature";
  signatories: Signatory[];
  /** "bottom" (default) pins it above the footer; "inline" places it where it falls in the content. */
  position?: "bottom" | "inline";
  /** How signatures share the row. Default: "spaceBetween" for several, "right" for one. */
  align?: Align | "spaceBetween";
  /** Width of each signature line (default 150). */
  signatureWidth?: number;
  /** Space above the line for the signature (default 40). */
  imageHeight?: number;
  /** Alignment of the text under the line (default "center"). */
  textAlign?: Align;
  lineColor?: Color;
  lineWidth?: number;
}

export type Block =
  | TextBlock
  | SignatureBlock
  | ImageBlock
  | SvgBlock
  | QrBlock
  | BarcodeBlock
  | LineBlock
  | RectBlock
  | SpacerBlock
  | PageBreakBlock
  | KeyValueGridBlock
  | TableBlock
  | ColumnsBlock
  | StackBlock
  | RepeatBlock;

/** Shortcut for one block's type, e.g. `BlockOf<"table">`. */
export type BlockOf<T extends Block["type"]> = Extract<Block, { type: T }>;

/** Which pages something appears on. Pages are numbered from 1. */
export interface PageRule {
  /** "all" (default), "first", "last", "notFirst", "notLast", "odd", "even", or page numbers like [1, 3]. */
  showOn?: "all" | "first" | "last" | "notFirst" | "notLast" | "odd" | "even" | number[];
  /** First page to appear on. */
  fromPage?: number;
  /** Last page to appear on; negative counts from the end (-1 is the last page). */
  toPage?: number;
}

export interface Band extends PageRule {
  marginTop?: number;
  marginBottom?: number;
  marginLeft?: number;
  marginRight?: number;
  blocks: Block[];
}

/** Text and/or an image drawn faintly across the page, centred. */
export interface Watermark extends PageRule {
  /** Template. */
  text?: string;
  color?: Color;
  /** Opacity of the text, and of the image unless it sets its own (default 0.15). */
  opacity?: number;
  fontSize?: number;
  /** Rotation of the text in degrees (default -45). */
  angle?: number;
  image?: {
    /** Template: data: URL, http(s) URL or (with allowFiles) a file path. PNG or JPEG. */
    src: string;
    /** Default: half the page width, keeping the image's proportions. */
    width?: number;
    height?: number;
    opacity?: number;
    /** Rotation in degrees (default 0). */
    angle?: number;
  };
}

export interface Pagination extends PageRule, Omit<TextStyle, "align"> {
  /** Template, default "Page {{$page}} of {{$pages}}". */
  text?: string;
  /** Default "bottom-center". */
  position?: "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
  /** Distance from the page edge (default 20). */
  margin?: number;
  /**
   * The page counted as page 1, e.g. 2 to skip a cover page. Also sets {{$page}} / {{$pages}} in header
   * and footer, and is the default `fromPage`.
   */
  numberFrom?: number;
}

export const PAGE_SIZES = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  A6: [297.64, 419.53],
  LETTER: [612, 792],
  LEGAL: [612, 1008],
} as const;

export interface CustomDocDefinition {
  /** Path or URL of the JSON Schema, for editor autocomplete in .json files. Ignored when rendering. */
  $schema?: string;
  /** A named size, or a custom one. Height "auto" makes one page exactly as tall as its content (receipts). */
  pageSize?: keyof typeof PAGE_SIZES | { width: number; height: number | "auto" };
  pageOrientation?: "portrait" | "landscape";
  margins?: { top: number; right: number; bottom: number; left: number };
  info?: { title?: string; author?: string; subject?: string; keywords?: string };
  /** For number/date formatters, e.g. "en-IN". */
  locale?: string;
  timezone?: string;
  /** Custom font families. */
  fonts?: Record<string, { normal: Binary; bold?: Binary; italic?: Binary; boldItalic?: Binary }>;
  /**
   * Font families (names from `fonts`) tried, in order, for characters the main font cannot draw,
   * e.g. a Devanagari font. A bundled Noto Sans always comes last and covers currency symbols (₹ ₦ ₩ ₽ ₺ ₿…).
   */
  fallbackFonts?: string[];
  defaultStyle?: TextStyle;
  /** Named styles that blocks pick with `style`. */
  styles?: Record<string, Style>;
  watermark?: Watermark;
  /** Drawn at the top of the pages its rule selects (every page by default). {{$page}} and {{$pages}} are available. */
  header?: Band;
  /** Drawn at the bottom of the pages its rule selects (every page by default). {{$page}} and {{$pages}} are available. */
  footer?: Band;
  /** Automatic page numbers, separate from header and footer. */
  pagination?: Pagination;
  content: Block[];
}

// ─────────────────── Runtime validation (for untrusted JSON) ───────────────────
// Annotated with the types above, so TypeScript flags any drift between the two.

const num = z.number().finite();
const pos = num.nonnegative();
const str = z.string();
const opt = <T extends z.ZodType>(t: T) => t.optional();
const width: z.ZodType<Width> = z.union([pos, z.literal("*"), z.templateLiteral([z.number(), "%"])]);
const align = z.enum(["left", "center", "right"]);
const binary: z.ZodType<Binary> = z.union([str, z.instanceof(Uint8Array)]);

const textStyle = {
  font: opt(str),
  fontSize: opt(pos),
  bold: opt(z.boolean()),
  italic: opt(z.boolean()),
  color: opt(str),
  align: opt(z.enum(["left", "center", "right", "justify"])),
  lineGap: opt(num),
  characterSpacing: opt(num),
  underline: opt(z.boolean()),
  strike: opt(z.boolean()),
  opacity: opt(z.number().min(0).max(1)),
};
const { align: _align, ...noAlign } = textStyle;
const pageRule = {
  showOn: opt(
    z.union([
      z.enum(["all", "first", "last", "notFirst", "notLast", "odd", "even"]),
      z.array(z.int().min(1)),
    ]),
  ),
  fromPage: opt(z.int().min(1)),
  toPage: opt(z.int()),
};
const boxStyle = {
  backgroundColor: opt(str),
  borderColor: opt(str),
  borderWidth: opt(pos),
  paddingTop: opt(pos),
  paddingRight: opt(pos),
  paddingBottom: opt(pos),
  paddingLeft: opt(pos),
};
const styleSchema: z.ZodType<Style> = z.strictObject({ ...textStyle, ...boxStyle });
const cellStyle = { ...textStyle, ...boxStyle, fillColor: opt(str) };
const cellStyleSchema: z.ZodType<CellStyle> = z.strictObject(cellStyle);
const common = {
  marginTop: opt(num),
  marginRight: opt(num),
  marginBottom: opt(num),
  marginLeft: opt(num),
  style: opt(z.union([str, z.array(str)])),
  showIf: opt(str),
  pageBreak: opt(z.enum(["before", "after"])),
  absolutePosition: opt(z.strictObject({ x: num, y: num })),
};

const blocks: z.ZodType<Block[]> = z.lazy(() => z.array(BlockSchema));
const cellOrText = z.union([
  str,
  z.strictObject({ text: opt(str), colSpan: opt(z.int().min(1)), ...cellStyle, blocks: opt(blocks) }),
]);

export const BlockSchema: z.ZodType<Block> = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("text"),
    text: str,
    link: opt(str),
    ...textStyle,
    ...boxStyle,
    ...common,
  }),
  z.strictObject({
    type: z.literal("image"),
    src: str,
    width: opt(pos),
    height: opt(pos),
    fit: opt(z.enum(["contain", "cover", "stretch"])),
    align: opt(align),
    placeholder: opt(z.boolean()),
    ...common,
  }),
  z.strictObject({
    type: z.literal("svg"),
    svg: str,
    width: opt(pos),
    height: opt(pos),
    align: opt(align),
    ...common,
  }),
  z.strictObject({
    type: z.literal("qr"),
    value: str,
    size: opt(pos),
    color: opt(str),
    errorCorrection: opt(z.enum(["L", "M", "Q", "H"])),
    align: opt(align),
    ...common,
  }),
  z.strictObject({
    type: z.literal("barcode"),
    value: str,
    format: opt(str),
    width: opt(pos),
    height: opt(pos),
    showText: opt(z.boolean()),
    align: opt(align),
    ...common,
  }),
  z.strictObject({
    type: z.literal("line"),
    lineWidth: opt(pos),
    color: opt(str),
    dash: opt(z.array(pos)),
    width: opt(pos),
    ...common,
  }),
  z.strictObject({
    type: z.literal("rect"),
    width: opt(pos),
    height: pos,
    fillColor: opt(str),
    borderColor: opt(str),
    borderWidth: opt(pos),
    radius: opt(pos),
    ...common,
  }),
  z.strictObject({ type: z.literal("spacer"), height: pos, ...common }),
  z.strictObject({ type: z.literal("pageBreak"), showIf: opt(str) }),
  z.strictObject({
    type: z.literal("keyValueGrid"),
    columns: z.array(z.array(z.strictObject({ key: str, value: str, showIf: opt(str) }))),
    columnWidths: opt(z.array(width)),
    columnGap: opt(pos),
    keyWidth: opt(pos),
    separator: opt(str),
    rowGap: opt(pos),
    keyTextStyle: opt(styleSchema),
    valueTextStyle: opt(styleSchema),
    ...textStyle,
    ...common,
  }),
  z.strictObject({
    type: z.literal("table"),
    widths: z.array(width).min(1),
    headerRows: opt(z.int().min(0)),
    repeatHeader: opt(z.boolean()),
    body: z.array(
      z.union([
        z.array(cellOrText),
        z.strictObject({
          isIterable: z.boolean(),
          iterableKey: str,
          content: z.array(cellOrText),
          showIf: opt(str),
        }),
      ]),
    ),
    defaultCell: opt(cellStyleSchema),
    layout: opt(
      z.strictObject({
        border: opt(z.enum(["all", "horizontal", "outer", "none"])),
        lineWidth: opt(pos),
        hLineColor: opt(str),
        vLineColor: opt(str),
        rowStyles: opt(z.record(z.string().regex(/^\d+$/), cellStyleSchema)),
        zebraColor: opt(str),
      }),
    ),
    ...textStyle,
    ...common,
  }),
  z.strictObject({
    type: z.literal("columns"),
    widths: opt(z.array(width)),
    columnGap: opt(pos),
    mode: opt(z.enum(["normal", "spaceBetween"])),
    columns: z.array(blocks),
    ...textStyle,
    ...common,
  }),
  z.strictObject({ type: z.literal("stack"), blocks, ...textStyle, ...boxStyle, ...common }),
  z.strictObject({ type: z.literal("repeat"), iterableKey: str, blocks, ...common }),
  z.strictObject({
    type: z.literal("signature"),
    signatories: z.array(
      z.strictObject({ image: opt(str), name: opt(str), title: opt(str), date: opt(str) }),
    ),
    position: opt(z.enum(["bottom", "inline"])),
    align: opt(z.enum(["left", "center", "right", "spaceBetween"])),
    signatureWidth: opt(pos),
    imageHeight: opt(pos),
    textAlign: opt(align),
    lineColor: opt(str),
    lineWidth: opt(pos),
    ...noAlign,
    ...common,
  }),
]);

const band: z.ZodType<Band> = z.strictObject({
  ...pageRule,
  marginTop: opt(num),
  marginBottom: opt(num),
  marginLeft: opt(num),
  marginRight: opt(num),
  blocks,
});

export const DocSchema: z.ZodType<CustomDocDefinition> = z.strictObject({
  $schema: opt(str),
  pageSize: opt(
    z.union([
      z.enum(Object.keys(PAGE_SIZES) as [keyof typeof PAGE_SIZES]),
      z.strictObject({ width: pos, height: z.union([pos, z.literal("auto")]) }),
    ]),
  ),
  pageOrientation: opt(z.enum(["portrait", "landscape"])),
  margins: opt(z.strictObject({ top: pos, right: pos, bottom: pos, left: pos })),
  info: opt(z.strictObject({ title: opt(str), author: opt(str), subject: opt(str), keywords: opt(str) })),
  locale: opt(str),
  timezone: opt(str),
  fonts: opt(
    z.record(
      str,
      z.strictObject({ normal: binary, bold: opt(binary), italic: opt(binary), boldItalic: opt(binary) }),
    ),
  ),
  fallbackFonts: opt(z.array(str)),
  defaultStyle: opt(z.strictObject(textStyle)),
  styles: opt(z.record(str, styleSchema)),
  watermark: opt(
    z.strictObject({
      ...pageRule,
      text: opt(str),
      image: opt(
        z.strictObject({
          src: str,
          width: opt(pos),
          height: opt(pos),
          opacity: opt(z.number().min(0).max(1)),
          angle: opt(num),
        }),
      ),
      color: opt(str),
      opacity: opt(z.number().min(0).max(1)),
      fontSize: opt(pos),
      angle: opt(num),
    }),
  ),
  pagination: opt(
    z.strictObject({
      ...pageRule,
      ...noAlign,
      text: opt(str),
      position: opt(
        z.enum(["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"]),
      ),
      margin: opt(pos),
      numberFrom: opt(z.int().min(1)),
    }),
  ),
  header: opt(band),
  footer: opt(band),
  content: blocks,
});

/** Millimetres to points. */
export const mm = (v: number) => (v * 72) / 25.4;
