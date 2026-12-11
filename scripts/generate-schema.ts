import { writeFileSync } from "node:fs";
import { jsonSchema } from "../src/index.js";

writeFileSync("schemas/document.schema.json", JSON.stringify(jsonSchema(), null, 2) + "\n");
console.log("wrote schemas/document.schema.json");
