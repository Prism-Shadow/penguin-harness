import Ajv from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import schema from "./workbenches/slides/bento-schema.generated.ts";

// Select the drawing variant before removing extra properties. Trying each
// oneOf branch in turn would strip fields belonging to later branches.
schema.$defs.element.discriminator = { propertyName: "type" };
const ajv = new Ajv({
  discriminator: true,
  strict: false,
  inlineRefs: false,
  messages: false,
  removeAdditional: true,
  code: { source: true, esm: true },
});
// Workbench handlers run without the plugin's node_modules.
const { outputFiles } = await build({
  stdin: { contents: standalone(ajv, ajv.compile(schema)), resolveDir: process.cwd() },
  platform: "node",
  format: "esm",
  bundle: true,
  write: false,
  minify: true,
});
await writeFile(
  "workbenches/slides/validate.generated.ts",
  "// @ts-nocheck\n" + outputFiles[0].text,
);
