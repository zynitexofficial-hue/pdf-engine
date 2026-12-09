/**
 * Showcase of every feature implemented up to 0.1.0. Run: pnpm tsx examples/showcase.ts
 * Writes examples/output/showcase.pdf, showcase-debug.pdf and showcase-receipt.pdf.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import {
  createEngine,
  findRegions,
  type ComponentDefinition,
  type ComponentNode,
  type DocumentTemplate,
} from "../src/index.js";

mkdirSync("examples/output", { recursive: true });

// ---------- engine with custom registrations ----------
const badge: ComponentDefinition<{ label: string; color: string }> = {
  type: "badge",
  props: z.object({ label: z.string(), color: z.string().default("#EA580C") }).strict(),
  defaultStyle: { fontSize: 7, fontWeight: 700, color: "#FFFFFF" },
  intrinsicWidth: (node, ctx) =>
    ctx.fonts.width(node.props.label, ctx.fonts.face("Helvetica", 700, false), 7) + 12,
  layout(node, ctx) {
    const face = ctx.fonts.face(node.style.fontFamily, node.style.fontWeight, node.style.italic);
    const w = ctx.fonts.width(node.props.label, face, node.style.fontSize) + 12;
    return {
      height: 12,
      paint(p, x, y) {
        p.draw({ kind: "rect", x, y, w, h: 12, radius: 6, fill: node.props.color });
        p.draw({
          kind: "text",
          x: x + 6,
          y: y + 8.5,
          text: node.props.label,
          font: face.key,
          size: node.style.fontSize,
          color: node.style.color,
          opacity: 1,
          width: w - 12,
          letterSpacing: 0,
          wordSpacing: 0,
          underline: false,
          strike: false,
        });
      },
    };
  },
};

const engine = createEngine({ locale: "en-IN", timezone: "Asia/Kolkata", strict: false })
  .registerComponent(badge)
  .registerComponent({
    type: "signature-line",
    template: {
      parameters: { role: "Authorised signatory" },
      body: {
        type: "stack",
        layout: { width: 60, marginTop: 8 },
        children: [
          { type: "line", props: { stroke: "$colors.secondary", strokeWidth: 0.75 }, layout: { height: 1 } },
          {
            type: "text",
            props: { value: "{{params.role}}" },
            style: { fontSize: 8, color: "$colors.muted", textAlign: "center" },
          },
        ],
      },
    },
  })
  .registerAsset("badge", "tests/fixtures/badge.png")
  .registerAsset("photo", "tests/fixtures/landscape.jpg")
  .registerAsset("logo", "tests/fixtures/logo.svg")
  .registerFormatter("stars", (v) => "*".repeat(Math.max(0, Math.min(5, Number(v)))))
  .registerTheme("zynitex", {
    colors: {
      primary: "#EA580C",
      secondary: "#171717",
      muted: "#737373",
      border: "#E5E7EB",
      soft: "#FFF7ED",
      ok: "#16A34A",
      bad: "#DC2626",
    },
    typography: { fontFamily: "Helvetica", fontSize: 9.5, lineHeight: 1.3 },
    spacing: { xs: 4, sm: 8, md: 12, lg: 20 },
  });

// ---------- template ----------
const figure = (node: ComponentNode, label: string): ComponentNode => ({
  type: "stack",
  layout: { gap: 1 },
  children: [
    node,
    { type: "text", props: { value: label }, style: { fontSize: 6.5, color: "$colors.muted" } },
  ],
});
const section = (n: string, title: string) => ({
  type: "heading",
  props: { value: `${n}. ${title}`, level: 2 },
  styleName: "section",
});
const caption = (value: string) => ({ type: "text", props: { value }, styleName: "caption" });
const lorem =
  "ZynPDF measures every word with real font metrics, wraps lines itself and splits paragraphs across pages while honouring orphan and widow limits. ";

const template: DocumentTemplate = {
  schemaVersion: "1.0",
  metadata: {
    title: "ZynPDF feature showcase",
    author: "Zynitex",
    subject: "Phase 0–2 + 4 features",
    keywords: ["zynpdf", "showcase"],
  },
  document: { pageSize: "A4", margin: "15mm", unit: "mm", headerGap: "4mm", footerGap: "4mm" },
  theme: { extends: "zynitex", colors: { primary: "#C2410C" } },
  variables: { product: "ZynPDF", version: "0.1.0" },
  // Template-level assets: inline data URLs or aliases of engine-registered assets.
  assets: {
    inlineBadge: {
      type: "image",
      source: `data:image/png;base64,${readFileSync("tests/fixtures/badge.png").toString("base64")}`,
    },
    brand: { type: "svg", source: "asset://logo" },
  },
  styles: {
    section: { color: "$colors.primary", fontSize: 13 },
    caption: { fontSize: 7.5, color: "$colors.muted", fontStyle: "italic" },
    card: {
      backgroundColor: "$colors.soft",
      borderWidth: "0.3mm",
      borderColor: "$colors.border",
      borderRadius: "2mm",
    },
    mono: { fontFamily: "Courier", fontSize: 8.5 },
  },
  components: {
    "kv-line": {
      parameters: { label: "Label", value: "-" },
      body: {
        type: "row",
        layout: { justifyContent: "space-between", marginBottom: 1 },
        children: [
          { type: "text", props: { value: "{{params.label}}" }, style: { color: "$colors.muted" } },
          { type: "text", props: { value: "{{params.value}}" }, style: { fontWeight: 700 } },
        ],
      },
    },
  },

  // ----- background: page frame on every page -----
  background: [
    {
      type: "rectangle",
      props: { stroke: "$colors.border", strokeWidth: 0.5, radius: 4 },
      layout: { position: "absolute", anchor: "page", x: "6mm", y: "6mm", width: "198mm", height: "285mm" },
    },
  ],

  // ----- header: different on first page via `when` -----
  header: [
    {
      type: "row",
      when: { field: "page.isFirst", operator: "eq", value: true },
      layout: { alignItems: "center", paddingBottom: 2 },
      style: { borderBottomWidth: "0.5mm", borderColor: "$colors.primary" },
      children: [
        { type: "circle", props: { radius: 4, fill: "$colors.primary" }, layout: { marginRight: 2 } },
        {
          type: "text",
          props: { value: "{{variables.product}} {{variables.version}}" },
          style: { fontWeight: 700, fontSize: 11 },
        },
        { type: "spacer", layout: { flex: 1 } },
        {
          type: "text",
          props: { value: "Generated for {{client.name | upper}}" },
          style: { color: "$colors.muted", fontSize: 8 },
        },
      ],
    },
    {
      type: "text",
      when: { field: "page.isFirst", operator: "eq", value: false },
      props: { value: "{{variables.product}} feature showcase — continued" },
      style: { fontSize: 8, color: "$colors.muted" },
      layout: { paddingBottom: 1 },
      // per-side border: only bottom
      pagination: {},
    },
  ],

  // ----- footer: page numbers + odd/even alignment -----
  footer: [
    {
      type: "divider",
      props: { thickness: 0.4, color: "#D4D4D4" },
      layout: { marginTop: 0, marginBottom: 1.5 },
    },
    {
      type: "row",
      children: [
        {
          type: "text",
          props: { value: "© Zynitex · {{generatedAt | date:long}}" },
          style: { fontSize: 7.5, color: "$colors.muted" },
          layout: { flex: 1 },
        },
        {
          type: "text",
          props: { value: "Page {{page.current}} of {{page.total}}" },
          style: { fontSize: 7.5, fontWeight: 700 },
          conditionalStyles: [
            {
              when: { field: "page.isLast", operator: "eq", value: true },
              style: { color: "$colors.primary" },
            },
          ],
        },
      ],
    },
  ],

  // ----- overlay: diagonal-free "SAMPLE" stamp, top layer, semi transparent -----
  overlay: [
    {
      type: "text",
      props: { value: "SAMPLE" },
      layout: { position: "absolute", anchor: "page", x: "150mm", y: "8mm", width: "50mm" },
      style: {
        fontSize: 22,
        fontWeight: 700,
        color: "$colors.bad",
        opacity: 0.25,
        letterSpacing: 4,
        textAlign: "right",
      },
    },
  ],

  body: [
    {
      id: "title",
      type: "heading",
      props: { value: "Feature showcase", level: 1 },
      style: { color: "$colors.secondary" },
    },
    {
      type: "paragraph",
      props: {
        value:
          "Every element on these pages comes from one JSON template plus a data object. Nothing is drawn by hand. Source: examples/showcase.ts",
      },
      style: { color: "$colors.muted" },
    },

    // 1 Typography
    section("1", "Typography"),
    {
      type: "stack",
      styleName: "card",
      layout: { padding: 3, gap: 1.5, marginBottom: 3 },
      children: [
        { type: "heading", props: { value: "Heading level 3", level: 3 } },
        { type: "heading", props: { value: "Heading level 5", level: 5 } },
        { type: "text", props: { value: "Bold 700 · " }, style: { fontWeight: 700 } },
        { type: "text", props: { value: "Italic text" }, style: { fontStyle: "italic" } },
        {
          type: "text",
          props: { value: "Bold italic in Times" },
          style: { fontFamily: "Times", fontWeight: "bold", fontStyle: "italic", fontSize: 12 },
        },
        { type: "text", props: { value: "Courier monospace via named style 'mono'" }, styleName: "mono" },
        { type: "text", props: { value: "Underlined text" }, style: { underline: true } },
        {
          type: "text",
          props: { value: "Strikethrough text" },
          style: { strike: true, color: "$colors.bad" },
        },
        { type: "text", props: { value: "L E T T E R   spacing 2pt" }, style: { letterSpacing: 2 } },
        {
          type: "text",
          props: { value: "Word spacing of 6pt between these words" },
          style: { wordSpacing: 6 },
        },
        { type: "text", props: { value: "Explicit line breaks:\nline two\nline three" } },
        { type: "link", props: { value: "Hyperlink: https://example.com", href: "https://example.com" } },
      ],
    },
    {
      type: "row",
      layout: { gap: 3, marginBottom: 3 },
      children: (["left", "center", "right", "justify"] as const).map((align) => ({
        type: "stack",
        layout: { flex: 1, padding: 2 },
        style: { borderWidth: 0.3, borderColor: "$colors.border", borderStyle: "dashed" },
        children: [
          {
            type: "text",
            props: { value: align.toUpperCase() },
            style: { fontSize: 7, fontWeight: 700, color: "$colors.primary" },
          },
          {
            type: "text",
            props: {
              value: "Text aligned to the " + align + " edge of its column, wrapping over several lines.",
            },
            style: { textAlign: align, fontSize: 8 },
          },
        ],
      })),
    },
    {
      type: "text",
      props: { value: lorem.repeat(3), maxLines: 2 },
      style: { textIndent: 6 },
      layout: { marginBottom: 1 },
    },
    caption("Above: maxLines: 2 with automatic ellipsis, plus a first-line textIndent of 6mm."),

    // 2 Data binding & formatters
    section("2", "Data binding & formatters"),
    {
      type: "row",
      layout: { gap: 4, marginBottom: 2 },
      children: [
        {
          type: "stack",
          styleName: "card",
          layout: { flex: 1, padding: 3 },
          children: [
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "currency:USD", value: "{{invoice.total | currency:USD}}" },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "number:2", value: "{{invoice.total | number:2}}" },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "percent:1", value: "{{invoice.discount | percent:1}}" },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "date:long", value: "{{invoice.date | date:long}}" },
              },
            },
            {
              type: "component",
              props: { name: "kv-line", parameters: { label: "time", value: "{{invoice.date | time}}" } },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: {
                  label: "datetime:medium:short",
                  value: "{{invoice.date | datetime:medium:short}}",
                },
              },
            },
          ],
        },
        {
          type: "stack",
          styleName: "card",
          layout: { flex: 1, padding: 3 },
          children: [
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: {
                  label: "upper / lower",
                  value: "{{client.name | upper}} / {{client.name | lower}}",
                },
              },
            },
            {
              type: "component",
              props: { name: "kv-line", parameters: { label: "title", value: "{{client.city | title}}" } },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "capitalize + trim", value: "{{client.note | trim | capitalize}}" },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "truncate:12", value: "{{client.note | trim | truncate:12}}" },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: {
                  label: "pad:6 / join",
                  value: "{{invoice.seq | pad:6}} / {{client.tags | join:' · '}}",
                },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: {
                  label: "boolean / default",
                  value: "{{invoice.paid | boolean:Paid:Unpaid}} / {{client.fax | default:'n/a'}}",
                },
              },
            },
            {
              type: "component",
              props: {
                name: "kv-line",
                parameters: { label: "custom: stars", value: "{{client.rating | stars}}" },
              },
            },
          ],
        },
      ],
    },
    caption(
      "Both cards reuse the local JSON component 'kv-line' with parameters. Escaped binding: \\{{not.bound}}",
    ),

    // 3 Conditions, repetition, conditional styles
    section("3", "Conditions, repetition & conditional styles"),
    {
      type: "row",
      layout: { gap: 2, alignItems: "center", marginBottom: 2 },
      children: [
        { type: "text", props: { value: "Invoice status:" } },
        {
          type: "badge",
          when: { field: "invoice.paid", operator: "eq", value: true },
          props: { label: "PAID", color: "#16A34A" },
        },
        {
          type: "badge",
          when: { field: "invoice.paid", operator: "ne", value: true },
          props: { label: "DUE", color: "#DC2626" },
        },
        {
          type: "badge",
          when: {
            and: [
              { field: "invoice.total", operator: "gte", value: 1000 },
              { not: { field: "client.tags", operator: "empty" } },
            ],
          },
          props: { label: "PRIORITY" },
        },
        {
          type: "badge",
          when: { field: "client.tags", operator: "contains", value: "vip" },
          props: { label: "VIP", color: "#7C3AED" },
        },
        { type: "text", props: { value: "(custom code component 'badge')" }, styleName: "caption" },
      ],
    },
    {
      type: "stack",
      layout: { marginBottom: 1 },
      style: { borderWidth: 0.3, borderColor: "$colors.border" },
      children: [
        {
          type: "row",
          style: { backgroundColor: "$colors.secondary", color: "#FFFFFF", fontWeight: 700, fontSize: 8 },
          pagination: { keepWithNext: true }, // header row travels with the first data row
          layout: { padding: [1.2, 2] },
          children: [
            { type: "text", props: { value: "#" }, layout: { width: 10 } },
            { type: "text", props: { value: "Item" }, layout: { flex: 1 } },
            { type: "text", props: { value: "Qty" }, layout: { width: 18 }, style: { textAlign: "right" } },
            {
              type: "text",
              props: { value: "Amount" },
              layout: { width: 30 },
              style: { textAlign: "right" },
            },
          ],
        },
        {
          type: "row",
          repeat: { source: "items", as: "item", indexAs: "i" },
          layout: { padding: [1, 2] },
          style: { borderBottomWidth: 0.2, borderColor: "$colors.border" },
          conditionalStyles: [
            {
              when: { field: "item.qty", operator: "gte", value: 10 },
              style: { backgroundColor: "#FEF2F2", color: "$colors.bad" },
            },
            {
              when: { field: "item.discounted", operator: "eq", value: true },
              style: { fontStyle: "italic" },
            },
          ],
          children: [
            { type: "text", props: { value: "{{i | pad:2}}" }, layout: { width: 10 } },
            {
              type: "stack",
              layout: { flex: 1 },
              children: [
                { type: "text", props: { value: "{{item.name}}" } },
                {
                  type: "text",
                  repeat: { source: "item.addons", as: "addon" },
                  props: { value: "+ {{addon}}" },
                  style: { fontSize: 7, color: "$colors.muted" },
                },
              ],
            },
            {
              type: "text",
              props: { value: "{{item.qty}}" },
              layout: { width: 18 },
              style: { textAlign: "right" },
            },
            {
              type: "text",
              props: { value: "{{item.amount | number:2}}" },
              layout: { width: 30 },
              style: { textAlign: "right" },
            },
          ],
        },
      ],
    },
    caption(
      "Repeat with indexAs, nested repeat (add-ons), red rows when qty >= 10, italic rows when discounted.",
    ),
    {
      type: "text",
      repeat: { source: "items", as: "big", filter: { field: "big.amount", operator: "gt", value: 500 } },
      props: { value: "Filtered repeat (amount > 500): {{big.name}}" },
      style: { fontSize: 8 },
    },
    {
      type: "text",
      repeat: {
        source: "refunds",
        as: "r",
        empty: {
          type: "text",
          props: { value: "Empty-state: no refunds for this invoice." },
          style: { fontSize: 8, color: "$colors.ok" },
        },
      },
      props: { value: "{{r}}" },
      layout: { marginBottom: 3 },
    },

    // 4 Row layout
    section("4", "Row layout: widths, justify & align"),
    {
      type: "row",
      layout: { gap: 2, marginBottom: 2 },
      children: [
        {
          type: "box",
          layout: { width: 30, padding: 1.5 },
          styleName: "card",
          children: [{ type: "text", props: { value: "fixed 30mm" } }],
        },
        {
          type: "box",
          layout: { width: "25%", padding: 1.5 },
          styleName: "card",
          children: [{ type: "text", props: { value: "25%" } }],
        },
        {
          type: "box",
          layout: { padding: 1.5 },
          styleName: "card",
          children: [{ type: "text", props: { value: "auto" } }],
        },
        {
          type: "box",
          layout: { flex: 1, padding: 1.5 },
          styleName: "card",
          children: [{ type: "text", props: { value: "flex 1" } }],
        },
        {
          type: "box",
          layout: { flex: 2, padding: 1.5 },
          styleName: "card",
          children: [{ type: "text", props: { value: "flex 2" } }],
        },
      ],
    },
    ...(["start", "center", "end", "space-between", "space-around", "space-evenly"] as const).map((j) => ({
      type: "row",
      layout: { justifyContent: j, marginBottom: 1, padding: 1 },
      style: { backgroundColor: "#FAFAFA" },
      children: [
        { type: "badge", props: { label: j } },
        { type: "badge", props: { label: "B", color: "#0EA5E9" } },
        { type: "badge", props: { label: "C", color: "#10B981" } },
      ],
    })),
    {
      type: "row",
      layout: { gap: 2, marginTop: 2, marginBottom: 3 },
      children: (["start", "center", "end", "stretch"] as const).map((a) => ({
        type: "row",
        layout: { flex: 1, alignItems: a, height: 18, padding: 1 },
        style: { borderWidth: 0.3, borderColor: "$colors.border" },
        children: [
          {
            type: "box",
            layout: { flex: 1, padding: 1 },
            style: { backgroundColor: "#DBEAFE" },
            children: [{ type: "text", props: { value: "align " + a }, style: { fontSize: 7 } }],
          },
        ],
      })),
    },

    // 5 Box model
    section("5", "Box model, borders & backgrounds"),
    {
      type: "row",
      layout: { gap: 3, marginBottom: 3, alignItems: "stretch" },
      children: [
        {
          type: "box",
          layout: { flex: 1, padding: 2 },
          style: { borderWidth: 0.6, borderColor: "$colors.primary", borderRadius: 3 },
          children: [{ type: "text", props: { value: "Solid, rounded" } }],
        },
        {
          type: "box",
          layout: { flex: 1, padding: 2 },
          style: { borderWidth: 0.6, borderColor: "#0EA5E9", borderStyle: "dashed" },
          children: [{ type: "text", props: { value: "Dashed border" } }],
        },
        {
          type: "box",
          layout: { flex: 1, padding: 2 },
          style: { borderWidth: 0.8, borderColor: "#10B981", borderStyle: "dotted" },
          children: [{ type: "text", props: { value: "Dotted border" } }],
        },
        {
          type: "box",
          layout: { flex: 1, padding: 2 },
          style: {
            borderLeftWidth: 1.5,
            borderLeftColor: "$colors.primary",
            borderBottomWidth: 0.4,
            borderBottomColor: "$colors.muted",
            backgroundColor: "$colors.soft",
          },
          children: [{ type: "text", props: { value: "Per-side borders" } }],
        },
        {
          type: "box",
          layout: { flex: 1, padding: 2 },
          style: { backgroundColor: "$colors.secondary", color: "#FFFFFF", opacity: 0.6 },
          children: [{ type: "text", props: { value: "Opacity 0.6" } }],
        },
      ],
    },
    {
      type: "stack",
      layout: { margin: [0, 20], padding: 3, marginBottom: 3 },
      style: { backgroundColor: "#F5F5F4", borderRadius: 2 },
      children: [
        {
          type: "text",
          props: { value: "Margin 20mm left/right, padding 3mm. Children aligned via alignSelf:" },
          style: { fontSize: 8 },
        },
        {
          type: "box",
          layout: { width: 40, alignSelf: "center", padding: 1 },
          style: { backgroundColor: "#FED7AA" },
          children: [{ type: "text", props: { value: "center" }, style: { textAlign: "center" } }],
        },
        {
          type: "box",
          layout: { width: 40, alignSelf: "end", padding: 1 },
          style: { backgroundColor: "#FED7AA" },
          children: [{ type: "text", props: { value: "end" }, style: { textAlign: "center" } }],
        },
      ],
    },

    // 6 Graphics
    section("6", "Vector graphics"),
    {
      type: "row",
      layout: { gap: 5, alignItems: "center", marginBottom: 2 },
      children: [
        { type: "rectangle", props: { fill: "$colors.primary" }, layout: { width: 22, height: 14 } },
        {
          type: "rectangle",
          props: { fill: "#FDE68A", stroke: "#B45309", strokeWidth: 1, radius: 3 },
          layout: { width: 22, height: 14 },
        },
        {
          type: "ellipse",
          props: { fill: "#A7F3D0", stroke: "#047857", strokeWidth: 1 },
          layout: { width: 26, height: 14 },
        },
        { type: "circle", props: { radius: 7, stroke: "#7C3AED", strokeWidth: 1.5, dash: [3, 2] } },
        {
          type: "polygon",
          props: {
            points: [
              [0, 14],
              [7, 0],
              [14, 14],
            ],
            fill: "#93C5FD",
            stroke: "#1D4ED8",
          },
          layout: { width: 14 },
        },
        {
          type: "path",
          props: {
            d: "M 0 20 C 10 0, 30 0, 40 20 S 70 40, 80 20",
            stroke: "#DC2626",
            strokeWidth: 1.5,
            scale: 1,
            height: 14,
          },
          layout: { width: 30 },
        },
        {
          type: "line",
          props: { from: [0, 14], to: [20, 0], stroke: "#0F766E", strokeWidth: 1.5 },
          layout: { width: 20, height: 14 },
        },
      ],
    },
    { type: "divider", props: { thickness: 1, color: "#0EA5E9" } },
    { type: "divider", props: { thickness: 1, color: "#10B981", lineStyle: "dashed" } },
    { type: "divider", props: { thickness: 1.2, color: "$colors.primary", lineStyle: "dotted" } },
    caption(
      "rectangle · rounded rectangle · ellipse · dashed circle · polygon · SVG path · line, then solid/dashed/dotted dividers.",
    ),

    // 7 Absolute & hybrid layout
    section("7", "Absolute & hybrid layout, zIndex"),
    {
      type: "box",
      layout: { height: 32, marginBottom: 3 },
      style: { backgroundColor: "#F0F9FF", borderWidth: 0.3, borderColor: "#7DD3FC" },
      children: [
        {
          type: "text",
          props: {
            value:
              "Flow content inside a 32mm box. The shapes below are absolutely positioned relative to this box and take no flow space.",
          },
          layout: { padding: 2 },
          style: { fontSize: 8 },
        },
        {
          type: "rectangle",
          props: { fill: "#F97316" },
          layout: { position: "absolute", x: 10, y: 12, width: 30, height: 15, zIndex: 1 },
        },
        {
          type: "rectangle",
          props: { fill: "#3B82F6" },
          layout: { position: "absolute", x: 25, y: 16, width: 30, height: 12, zIndex: 3 },
        },
        {
          type: "rectangle",
          props: { fill: "#22C55E" },
          layout: { position: "absolute", x: 40, y: 10, width: 30, height: 12, zIndex: 2 },
        },
        {
          type: "text",
          props: { value: "zIndex: orange 1 · green 2 · blue 3 (on top)" },
          layout: { position: "absolute", x: 80, y: 18, width: 90 },
          style: { fontSize: 8, fontWeight: 700 },
        },
        {
          type: "text",
          props: { value: "x 90%, y 80%" },
          layout: { position: "absolute", x: "88%", y: "80%", width: 30 },
          style: { fontSize: 6, color: "$colors.muted" },
        },
      ],
    },

    // 8 Pagination
    section("8", "Pagination"),
    {
      type: "paragraph",
      props: {
        value:
          "The paragraph below is long enough to cross a page boundary. It is split by line, keeping at least 3 lines on each side (minLinesBeforeBreak / minLinesAfterBreak), and justified. " +
          lorem.repeat(45),
      },
      style: { textAlign: "justify" },
      pagination: { minLinesBeforeBreak: 3, minLinesAfterBreak: 3 },
    },
    {
      type: "stack",
      styleName: "card",
      layout: { padding: 3, marginBottom: 3 },
      pagination: { keepTogether: true },
      children: [
        { type: "heading", props: { value: "keepTogether card", level: 4 } },
        {
          type: "text",
          props: {
            value:
              "This card has keepTogether: true, so it moves to the next page as a whole instead of being split.",
          },
        },
        {
          type: "component",
          props: { name: "kv-line", parameters: { label: "Client", value: "{{client.name}}" } },
        },
        {
          type: "component",
          props: { name: "kv-line", parameters: { label: "City", value: "{{client.city | title}}" } },
        },
      ],
    },
    { type: "heading", props: { value: "Headings use keepWithNext", level: 4 } },
    {
      type: "text",
      props: {
        value:
          "A heading is never left alone at the bottom of a page; it always travels with the block that follows it.",
      },
    },
    { type: "pageBreak" },

    // 9 Explicit page break target
    section("9", "After an explicit pageBreak"),
    {
      type: "text",
      props: {
        value:
          "This page starts because of a { type: \"pageBreak\" } node. The footer shows 'Page x of y' in the primary colour only on the last page (conditional style using page.isLast). The header switched to its compact form after page 1 (when: page.isFirst).",
      },
    },
    {
      type: "stack",
      layout: { marginTop: 4 },
      children: [
        {
          type: "text",
          props: {
            value:
              "Reusable components: a globally registered JSON component with default and overridden parameters:",
          },
          style: { fontSize: 8 },
        },
        {
          type: "row",
          layout: { justifyContent: "space-between" },
          children: [
            { type: "component", props: { name: "signature-line" } },
            {
              type: "component",
              props: { name: "signature-line", parameters: { role: "Received by {{client.name}}" } },
            },
          ],
        },
      ],
    },
    {
      type: "box",
      layout: { height: 20, marginTop: 6 },
      pagination: { overflow: "clip" },
      style: { borderWidth: 0.3, borderColor: "$colors.bad" },
      children: [
        {
          type: "text",
          props: {
            value:
              'overflow: "clip" — this fixed 20mm box holds more text than fits, so it is clipped (with a warning) instead of spilling. ' +
              lorem.repeat(4),
          },
          layout: { padding: 2 },
        },
      ],
    },

    // 10 Images, SVG, QR codes & barcodes
    { type: "pageBreak" },
    section("10", "Images, SVG, QR codes & barcodes"),
    { type: "heading", props: { value: "Raster images (PNG with alpha, JPEG)", level: 5 } },
    {
      type: "row",
      layout: { gap: 4, alignItems: "end", marginBottom: 1 },
      children: [
        figure(
          { type: "image", props: { src: "asset://badge" }, layout: { width: 22 } },
          "PNG + alpha, 22mm",
        ),
        figure(
          {
            type: "image",
            props: { src: "asset://inlineBadge" },
            layout: { width: 22 },
            style: { opacity: 0.35 },
          },
          "data: URL, opacity 0.35",
        ),
        figure(
          { type: "image", props: { src: "asset://photo" }, layout: { width: 48 } },
          "JPEG, auto height",
        ),
        figure(
          {
            type: "image",
            props: { src: "asset://photo", fit: "cover" },
            layout: { width: 24, height: 24 },
            style: { borderRadius: 12 },
          },
          "cover + round",
        ),
        figure(
          {
            type: "image",
            props: { src: "asset://photo", fit: "stretch" },
            layout: { width: 34, height: 14 },
          },
          "stretch 34x14",
        ),
      ],
    },
    {
      type: "row",
      layout: { gap: 4, marginBottom: 3 },
      children: (["left", "center", "right"] as const).map((align) =>
        figure(
          {
            type: "image",
            props: { src: "asset://photo", fit: "contain", align },
            layout: { width: 50, height: 16 },
            style: { backgroundColor: "#F5F5F4" },
          },
          `contain in 50x16, align ${align}`,
        ),
      ),
    },
    { type: "heading", props: { value: "SVG (sanitised, drawn as vectors)", level: 5 } },
    {
      type: "row",
      layout: { gap: 6, alignItems: "center", marginBottom: 3 },
      children: [
        figure(
          { type: "svg", props: { src: "asset://brand" }, layout: { width: 55 } },
          "registered SVG via template alias",
        ),
        figure(
          { type: "svg", props: { content: "{{chartSvg}}" }, layout: { width: 40 } },
          "inline SVG from data",
        ),
        figure(
          {
            type: "svg",
            props: { src: "asset://logo", preserveAspectRatio: "xMidYMid meet" },
            layout: { width: 40, height: 20 },
            style: { backgroundColor: "#F5F5F4" },
          },
          "fixed box, meet",
        ),
      ],
    },
    { type: "heading", props: { value: "QR codes (vector)", level: 5 } },
    {
      type: "row",
      layout: { gap: 6, alignItems: "end", marginBottom: 3 },
      children: [
        figure({ type: "qrcode", props: { value: "{{payment.upi}}", size: "28mm" } }, "UPI payment, ECC M"),
        figure(
          {
            type: "qrcode",
            props: {
              value: "{{payment.invoiceUrl}}",
              size: "22mm",
              errorCorrection: "H",
              color: "$colors.primary",
            },
          },
          "ECC H, brand colour",
        ),
        figure(
          {
            type: "qrcode",
            props: {
              value: "ZYN-0042",
              size: "16mm",
              errorCorrection: "L",
              quietZone: 1,
              color: "#FFFFFF",
              background: "#171717",
            },
          },
          "inverted, quiet zone 1",
        ),
      ],
    },
    { type: "heading", props: { value: "Barcodes (vector, validated per symbology)", level: 5 } },
    {
      type: "row",
      layout: { gap: 6, alignItems: "end", marginBottom: 2 },
      children: [
        figure({ type: "barcode", props: { format: "code128", value: "{{invoice.number}}" } }, "Code 128"),
        figure(
          { type: "barcode", props: { format: "ean13", value: "{{product.ean}}" } },
          "EAN-13 (check digit added)",
        ),
        figure({ type: "barcode", props: { format: "upca", value: "03600029145" } }, "UPC-A"),
        figure(
          { type: "barcode", props: { format: "code39", value: "ZYN42", height: "8mm" } },
          "Code 39, 8mm",
        ),
      ],
    },
    {
      type: "row",
      layout: { gap: 6, alignItems: "end", marginBottom: 2 },
      children: [
        figure({ type: "barcode", props: { format: "itf14", value: "1540014128876" } }, "ITF-14"),
        figure(
          { type: "barcode", props: { format: "ean8", value: "9638507", color: "#1D4ED8" } },
          "EAN-8, blue",
        ),
        figure(
          {
            type: "barcode",
            props: {
              format: "datamatrix",
              value: "{{invoice.number}}|{{invoice.total}}",
              moduleWidth: "0.8mm",
            },
          },
          "Data Matrix",
        ),
        figure(
          {
            type: "barcode",
            props: { format: "pdf417", value: "ZynPDF {{variables.version}}", moduleWidth: "0.3mm" },
          },
          "PDF417",
        ),
      ],
    },
  ],
};

const data = {
  generatedAt: "2026-12-10T10:30:00+05:30",
  client: {
    name: "ABC Restaurant",
    city: "new delhi",
    note: "  preferred client since 2019  ",
    tags: ["vip", "dine-in"],
    rating: 4,
  },
  invoice: {
    number: "INV-001",
    total: 2540.5,
    discount: 0.125,
    date: "2026-12-10T14:05:00+05:30",
    seq: 42,
    paid: true,
  },
  items: [
    { name: "Masala Tea", qty: 4, amount: 160, addons: ["Extra ginger"] },
    { name: "Paneer Tikka", qty: 2, amount: 640, discounted: true, addons: [] },
    { name: "Butter Naan", qty: 12, amount: 480, addons: ["Garlic", "Extra butter"] },
    { name: "Veg Biryani", qty: 3, amount: 1260.5, addons: [] },
  ],
  refunds: [],
  product: { ean: "590123412345" },
  payment: {
    upi: "upi://pay?pa=abcrestaurant@upi&pn=ABC%20Restaurant&am=2540.50&cu=INR&tn=INV-001",
    invoiceUrl: "https://zynitex.com/i/INV-001",
  },
  chartSvg:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" rx="6" fill="#F8FAFC"/>' +
    '<rect x="12" y="40" width="16" height="30" fill="#EA580C"/><rect x="36" y="25" width="16" height="45" fill="#F97316"/>' +
    '<rect x="60" y="50" width="16" height="20" fill="#FDBA74"/><rect x="84" y="12" width="16" height="58" fill="#C2410C"/>' +
    '<path d="M12 70 H108" stroke="#171717" stroke-width="1.5"/></svg>',
};

const main = await engine.generate({ template, data, options: { includeLayout: true } });
await main.save("examples/output/showcase.pdf");
console.log(`showcase.pdf: ${main.pageCount} pages, ${main.size} bytes, ${main.durationMs}ms`);
console.log(
  "warnings:",
  main.warnings.map((w) => `${w.code} @ ${w.path}`),
);
const title = findRegions(main.layout!, "title")[0]!;
console.log("inspection: title at", {
  page: title.page,
  x: title.x,
  y: title.y,
  w: title.width,
  h: title.height,
});

const debug = await engine.generate({
  template,
  data,
  options: { debug: { showBoundaries: true, showMargins: true, showComponentIds: true } },
});
await debug.save("examples/output/showcase-debug.pdf");
console.log(`showcase-debug.pdf: ${debug.pageCount} pages`);

// ---------- receipt mode ----------
const receipt: DocumentTemplate = {
  schemaVersion: "1.0",
  document: { mode: "receipt", pageSize: { width: "80mm", height: "auto" }, margin: "4mm", unit: "mm" },
  theme: { typography: { fontFamily: "Courier", fontSize: 8, lineHeight: 1.25 } },
  header: [
    {
      type: "svg",
      props: { src: "asset://logo" },
      layout: { width: 36, alignSelf: "center", marginBottom: 1 },
    },
    {
      type: "text",
      props: { value: "{{client.name | upper}}" },
      style: { textAlign: "center", fontWeight: 700, fontSize: 11 },
    },
    {
      type: "text",
      props: { value: "{{client.city | title}} · Bill #{{invoice.seq | pad:6}}" },
      style: { textAlign: "center" },
    },
    { type: "divider", props: { lineStyle: "dashed", color: "#000000" } },
  ],
  body: [
    {
      type: "row",
      repeat: { source: "items", as: "item" },
      children: [
        { type: "text", props: { value: "{{item.qty}} x {{item.name}}" }, layout: { flex: 1 } },
        {
          type: "text",
          props: { value: "{{item.amount | number:2}}" },
          style: { textAlign: "right" },
          layout: { width: 18 },
        },
      ],
    },
    { type: "divider", props: { lineStyle: "dashed", color: "#000000" } },
    {
      type: "row",
      style: { fontWeight: 700, fontSize: 10 },
      children: [
        { type: "text", props: { value: "TOTAL" }, layout: { flex: 1 } },
        { type: "text", props: { value: "{{invoice.total | number:2}}" }, style: { textAlign: "right" } },
      ],
    },
    { type: "text", props: { value: "Paid: {{invoice.paid | boolean:YES:NO}}" }, layout: { marginTop: 1 } },
    {
      type: "text",
      props: { value: "Scan to pay via UPI" },
      style: { textAlign: "center" },
      layout: { marginTop: 2 },
    },
    { type: "qrcode", props: { value: "{{payment.upi}}", size: "30mm" }, layout: { alignSelf: "center" } },
    {
      type: "barcode",
      props: { format: "code128", value: "{{invoice.number}}", height: "9mm" },
      layout: { alignSelf: "center", marginTop: 1 },
    },
  ],
  footer: [
    { type: "divider", props: { lineStyle: "dotted", color: "#000000" } },
    {
      type: "text",
      props: { value: "Thank you! Visit again.\n{{generatedAt | datetime:medium:short}}" },
      style: { textAlign: "center", fontSize: 7 },
    },
  ],
};
const r = await engine.generate({ template: receipt, data, options: { includeLayout: true } });
await r.save("examples/output/showcase-receipt.pdf");
const p = r.layout!.pages[0]!;
console.log(
  `showcase-receipt.pdf: ${p.width}pt x ${p.height}pt (${(p.height / (72 / 25.4)).toFixed(1)}mm tall, computed from content)`,
);
