import { writeFileSync } from "node:fs";
import { createEngine } from "../src/index.js";

writeFileSync("schemas/zynpdf-1.0.schema.json", JSON.stringify(createEngine().getSchema(), null, 2) + "\n");
console.log("wrote schemas/zynpdf-1.0.schema.json");
