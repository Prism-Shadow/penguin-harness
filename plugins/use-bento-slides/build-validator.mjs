import Ajv from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import schema from "./workbenches/slides/bento-schema.generated.ts";

// The site discloses only the selected document and slide properties. Let Bento
// define their shapes and Ajv remove everything else in the same validation pass.
const disclose = (definition, keys) => {
  const { properties } = definition;
  for (const key of Object.keys(properties)) if (!keys.includes(key)) delete properties[key];
};
disclose(schema.$defs.doc, ["format", "version", "title", "size", "theme", "present", "slides"]);
disclose(schema.$defs.slide, [
  "id",
  "name",
  "background",
  "themeRefs",
  "transition",
  "stateOf",
  "hover",
  "unnumbered",
  "elements",
]);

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
