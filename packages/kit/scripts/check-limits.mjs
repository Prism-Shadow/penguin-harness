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
// What is in use with the parts that move in from the app's screens in these days (12-25), and 3 %:
// 271,829 of JavaScript and 75,225 of styles. The commit that set them names each part's bytes. They go
// down again after kit/css-diet.
// 900 bytes of the room moved from JavaScript to styles for kit/kit-insides and 200 for the fade a
// reply arrives with (12-25); the sum is the same.
// 100 more of styles for the dock on a window's top row (12-25), whose rules left the app's own sheet.
// 3,000 of JavaScript down (12-25): the emoji table keeps rules in place of each toned emoji.
// 420 more of styles for the variants of the last screens made by hand (kit/last-variants, 12-25), whose
// classes left the screens: 650 in and 100 to spare for the screens' own finds, 330 out again where recipes said
// the same twice.
// 400 of JavaScript and 400 of styles for the parts' `color`, the colors a thing gets from its id and the color
// of a control that is on (kit/component-colours, 12-26).
// 830 of styles down (12-29): every selector written out packs better than the lists did.
budget(
  "Kit JS (gzip)",
  js.reduce((sum, f) => sum + size(f.contents), 0),
  277_300,
);
budget("Kit CSS (gzip)", size(css), 79_000);
// No page loads the declarations: our own type check does, and an Agent that writes a page reads the
// same declarations in one file (build-workbench.mjs). 331,330 in use since lean-types.mjs leaves out
// what says nothing to a reader (369,447 before), and 5 %. 2,300 more for the names and the one line
// each of those variants has. 2,700 more for `color` on seven parts and the five names behind it (12-26).
const themes = declarations.filter((f) => /^(?:themes|fonts)[\\/]/.test(f));
const bytes = (files) =>
  files.reduce((sum, f) => sum + readFileSync(join(declRoot, f)).length, 0);
budget("Kit declarations", bytes(declarations.filter((f) => !themes.includes(f))), 354_200);
// The themes' code (`/boot`, `/themes`, `/credits`) is no part of the index: only the app's own shell
// and its Appearance page import it, and no Agent's page gets it. 43,946 in use, and 5 %.
budget("The themes' declarations", bytes(themes), 46_143);
