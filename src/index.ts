import { writeFile } from "node:fs/promises";
import { z } from "zod";
import { render } from "./render.js";
import { DocSchema, type CustomDocDefinition } from "./schema.js";

export * from "./schema.js";
export { FORMATTERS } from "./template.js";
export * from "./format.js";

export interface RenderOptions {
  /** Also write the PDF to this path. */
  outputPath?: string;
  /**
   * Let image `src` and font paths read local files. Off by default because templates may come
   * from users; turn it on only for templates you wrote.
   */
  allowFiles?: boolean;
  /** Called for problems that do not stop rendering, such as an image replaced by its placeholder. */
  onWarning?: (message: string) => void;
}

/**
 * Render a document to PDF bytes. The definition is validated first, so JSON from users is safe to
 * pass. The third argument may be an output path or options.
 */
export async function renderCustomPdf(
  def: CustomDocDefinition,
  data: unknown = {},
  options: string | RenderOptions = {},
): Promise<Buffer> {
  const opts = typeof options === "string" ? { outputPath: options } : options;
  const parsed = DocSchema.safeParse(def);
  if (!parsed.success) throw new Error(`Invalid document definition:\n${z.prettifyError(parsed.error)}`);
  const pdf = await render(parsed.data, data, opts.allowFiles ?? false, opts.onWarning ?? (() => {}));
  if (opts.outputPath) await writeFile(opts.outputPath, pdf);
  return pdf;
}

/** JSON Schema for document definitions, for editor autocomplete in .json template files. */
export const jsonSchema = () => z.toJSONSchema(DocSchema, { unrepresentable: "any" });
