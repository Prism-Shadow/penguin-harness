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
budget(
  "Kit JS (gzip)",
  js.reduce((sum, f) => sum + size(f.contents), 0),
  256 * 1024,
);
// 71 KiB: 71,694 bytes are in use, the new message box included, since the fallbacks no supported
// browser reads, the second copies and the unused utilities went (75,331 before); about 1 KiB is
// room.
budget("Kit CSS (gzip)", size(css), 71 * 1024);
// 328 KiB since the App Center's grid (+2.3 KB) and Settings (+0.4 KB) reached 328,005 bytes; the
// message box (+1.9 KB), the context menus and the overlays (+2.0 KB each) are measured to follow.
// No page loads the declarations: the type check does, and an agent that writes an app.
budget(
  "Kit declarations",
  declarations.reduce((sum, f) => sum + readFileSync(join(declRoot, f)).length, 0),
  328 * 1024,
);
