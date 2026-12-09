import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface ParsedPdf {
  pages: { width: number; height: number; text: string; items: { str: string; x: number; y: number }[] }[];
  info: Record<string, unknown>;
}

/** Parse a PDF with PDF.js: page sizes, text (top-left y coordinates) and metadata. */
export async function parsePdf(bytes: Uint8Array): Promise<ParsedPdf> {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [, , w, h] = page.view as [number, number, number, number];
    const tc = await page.getTextContent();
    const items = (tc.items as { str: string; transform: number[] }[])
      .filter((it) => it.str.trim() !== "")
      .map((it) => ({ str: it.str, x: it.transform[4]!, y: h - it.transform[5]! }));
    pages.push({ width: w, height: h, text: items.map((i) => i.str).join("\n"), items });
  }
  const meta = await doc.getMetadata();
  await task.destroy();
  return { pages, info: meta.info as Record<string, unknown> };
}
