import { box, column, container, divider, pageBreak, row, spacer, stack } from "./containers.js";
import { circle, ellipse, line, path, polygon, rectangle } from "./graphics.js";
import { barcode, image, qrcode, svg } from "./media.js";
import { heading, link, paragraph, text } from "./text.js";
import type { ComponentDefinition } from "./types.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const BUILTIN_COMPONENTS: ComponentDefinition<any>[] = [
  text,
  heading,
  paragraph,
  link,
  stack,
  column,
  box,
  container,
  row,
  spacer,
  divider,
  pageBreak,
  rectangle,
  ellipse,
  circle,
  line,
  polygon,
  path,
  image,
  svg,
  qrcode,
  barcode,
];

/** Reserved by the compiler for JSON component references. */
export const RESERVED_TYPES = new Set(["component"]);
