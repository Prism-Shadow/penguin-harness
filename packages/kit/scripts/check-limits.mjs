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
// The three limits are what is in use and 3 %, since the parts that the app's screens drew by hand
// moved in here (12-25): 266,980 of JavaScript, 73,305 of styles, 350,996 of declarations, Board,
// useDrag and the approval card's parts included.
budget(
  "Kit JS (gzip)",
  js.reduce((sum, f) => sum + size(f.contents), 0),
  274_989,
);
budget("Kit CSS (gzip)", size(css), 75_504);
// No page loads the declarations: the type check does, and an agent that writes an app.
budget(
  "Kit declarations",
  declarations.reduce((sum, f) => sum + readFileSync(join(declRoot, f)).length, 0),
  361_526,
);
