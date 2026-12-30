/** Reproducible limits for the Kit itself. External runtime packages and optional fonts are separate. */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ["src/index.ts"],
  bundle: true,
  write: false,
  packages: "external",
  format: "esm",
  target: "es2022",
  minify: true,
  jsx: "automatic",
  outdir: "dist",
});
const size = (data) => gzipSync(data, { level: 9 }).length;
const js = outputFiles.filter((file) => file.path.endsWith(".js"));
if (!js.length) throw new Error("No Kit JavaScript output");
const css = readFileSync(join(root, "dist/prebuilt.css"));
execFileSync(process.execPath, ["../web/scripts/gen-kit-types.mjs"], {
  cwd: root,
  stdio: "inherit",
});
const declRoot = join(root, "node_modules/.cache/penguin-kit-types/src");
const declarations = readdirSync(declRoot, { recursive: true })
  .filter((file) => file.endsWith(".d.ts"))
  .sort();
if (!declarations.includes("index.d.ts")) throw new Error("Missing public declarations");

function budget(label, actual, limit) {
  console.log(`${label} = ${actual} bytes (limit ${limit})`);
  if (actual <= limit) return;
  console.error(
    `FAILED: ${label} is ${actual - limit} bytes over its limit. First look for what nobody uses any ` +
      "more or what stands there twice; raise the limit only in a commit of its own that says where " +
      "the bytes went.",
  );
  process.exitCode = 1;
}
// What is in use, and a few per cent to spare. A number goes up only in a commit of its own that says
// where the bytes went, and down again whenever something was made smaller.
budget(
  "Kit JS (gzip)",
  js.reduce((sum, f) => sum + size(f.contents), 0),
  277_300,
);
budget("Kit CSS (gzip)", size(css), 79_000);
// No page loads the declarations: our own type check does, and an Agent that writes a page reads the
// same declarations in one file (build-workbench.mjs), without what says nothing to a reader.
const themes = declarations.filter((f) => /^(?:themes|fonts)[\\/]/.test(f));
const bytes = (files) =>
  files.reduce((sum, f) => sum + readFileSync(join(declRoot, f)).length, 0);
budget("Kit declarations", bytes(declarations.filter((f) => !themes.includes(f))), 354_200);
// The themes' code (`/boot`, `/themes`, `/credits`) is no part of the index: only the app's own shell
// and its Appearance page import it, and no Agent's page gets it.
budget("The themes' declarations", bytes(themes), 46_143);
