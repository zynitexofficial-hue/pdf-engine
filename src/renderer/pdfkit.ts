import PDFDocument from "pdfkit";
import SVGtoPDF from "svg-to-pdfkit";
import type { DrawOp, PlannedOp, RenderPlan } from "../layout/plan.js";

type PDFDoc = InstanceType<typeof PDFDocument>;

export interface RenderOptions {
  info: {
    Title?: string;
    Author?: string;
    Subject?: string;
    Keywords?: string;
    Creator?: string;
    Producer?: string;
    CreationDate?: Date;
  };
  fonts: ReadonlyMap<string, Buffer>;
  compress: boolean;
  debug?: { showBoundaries?: boolean; showMargins?: boolean; showComponentIds?: boolean };
}

function stroke(doc: PDFDoc, op: Extract<DrawOp, { fill?: string }>) {
  doc.save();
  doc.opacity(op.opacity ?? 1);
  if (op.dash) doc.dash(op.dash[0], { space: op.dash[1] });
  if (op.lineWidth) doc.lineWidth(op.lineWidth);
  if (op.fill && op.stroke) doc.fillAndStroke(op.fill, op.stroke);
  else if (op.fill) doc.fill(op.fill);
  else if (op.stroke) doc.stroke(op.stroke);
  doc.restore();
}

// openImage exists in PDFKit but is missing from @types/pdfkit.
type ImageCache = Map<Buffer, unknown>;
const openImage = (doc: PDFDoc, data: Buffer): unknown =>
  (doc as unknown as { openImage(b: Buffer): unknown }).openImage(data);

function draw(doc: PDFDoc, { op }: PlannedOp, images: ImageCache): void {
  switch (op.kind) {
    case "text":
      doc.save();
      doc.font(op.font).fontSize(op.size).fillColor(op.color, op.opacity);
      doc.text(op.text, op.x, op.y, {
        lineBreak: false,
        baseline: "alphabetic",
        characterSpacing: op.letterSpacing,
        wordSpacing: op.wordSpacing,
        underline: op.underline,
        strike: op.strike,
        ...(op.link && { link: op.link }),
      });
      doc.restore();
      return;
    case "rect":
      if (op.radius > 0) doc.roundedRect(op.x, op.y, op.w, op.h, op.radius);
      else doc.rect(op.x, op.y, op.w, op.h);
      return stroke(doc, op);
    case "ellipse":
      doc.ellipse(op.cx, op.cy, op.rx, op.ry);
      return stroke(doc, op);
    case "line":
      doc.moveTo(op.x1, op.y1).lineTo(op.x2, op.y2);
      return stroke(doc, op);
    case "polygon":
      doc.polygon(...op.points);
      return stroke(doc, op);
    case "path":
      doc.save();
      doc.translate(op.x, op.y).scale(op.scale).path(op.d);
      stroke(doc, { ...op, lineWidth: op.lineWidth ? op.lineWidth / op.scale : 0 });
      doc.restore();
      return;
    case "image": {
      doc.save();
      if (op.radius > 0) doc.roundedRect(op.x, op.y, op.w, op.h, op.radius).clip();
      else if (op.fit === "cover") doc.rect(op.x, op.y, op.w, op.h).clip();
      doc.opacity(op.opacity);
      // One XObject per distinct image, however often it is drawn.
      let img = images.get(op.data);
      if (!img) images.set(op.data, (img = openImage(doc, op.data)));
      const box: [number, number] = [op.w, op.h];
      const opts =
        op.fit === "stretch"
          ? { width: op.w, height: op.h }
          : { [op.fit === "cover" ? "cover" : "fit"]: box, align: op.align, valign: op.valign };
      doc.image(img as never, op.x, op.y, opts as PDFKit.Mixins.ImageOption);
      doc.restore();
      return;
    }
    case "svg":
      doc.save();
      doc.opacity(op.opacity);
      SVGtoPDF(doc as never, op.svg, op.x, op.y, {
        width: op.w,
        height: op.h,
        preserveAspectRatio: op.preserveAspectRatio,
        // Sanitised SVG only references #fragments and inline data: images; never load anything else.
        imageCallback: (link) => (link.startsWith("data:image/") ? link : ""),
        documentCallback: () => "",
      });
      doc.restore();
      return;
    case "clip":
      doc.save();
      doc.rect(op.x, op.y, op.w, op.h).clip();
      for (const o of op.ops) draw(doc, o, images);
      doc.restore();
      return;
  }
}

/** Execute a render plan with PDFKit. Returns the (un-ended) document; call `end()` after piping. */
export function renderPlan(plan: RenderPlan, opts: RenderOptions): PDFDoc {
  // PDFKit crashes on undefined info values.
  const info = Object.fromEntries(Object.entries(opts.info).filter(([, v]) => v !== undefined));
  const doc = new PDFDocument({ autoFirstPage: false, compress: opts.compress, info });
  for (const [key, bytes] of opts.fonts) doc.registerFont(key, bytes);
  const images: ImageCache = new Map();
  for (const page of plan.pages) {
    doc.addPage({ size: [page.width, page.height], margin: 0 });
    for (const op of page.ops) draw(doc, op, images);
    if (opts.debug) drawDebug(doc, page, opts.debug);
  }
  return doc;
}

/** Debug overlays are drawn after content and never affect layout. */
function drawDebug(doc: PDFDoc, page: RenderPlan["pages"][number], d: NonNullable<RenderOptions["debug"]>) {
  doc.save();
  if (d.showMargins) {
    const c = page.contentBox;
    doc.rect(c.x, c.y, c.width, c.height).dash(2, { space: 2 }).lineWidth(0.5).stroke("#2563EB").undash();
    const b = page.bodyBox;
    doc.rect(b.x, b.y, b.width, b.height).dash(1, { space: 3 }).lineWidth(0.5).stroke("#16A34A").undash();
  }
  for (const r of page.regions) {
    if (d.showBoundaries) doc.rect(r.x, r.y, r.width, r.height).lineWidth(0.3).stroke("#DC2626");
    if (d.showComponentIds)
      doc
        .font("Helvetica")
        .fontSize(4)
        .fillColor("#DC2626")
        .text(r.instanceId, r.x + 1, r.y + 1, { lineBreak: false });
  }
  doc.restore();
}
