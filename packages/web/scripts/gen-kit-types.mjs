#!/usr/bin/env node
/**
 * The component kit's declarations, for this package's type check (and the gallery's, which
 * reads the app's sources).
 *
 * The app compiles the kit from its TypeScript source (vite.config.ts aliases
 * `@prismshadow/penguin-kit` to packages/kit/src), but it cannot type-check that source: the kit
 * is written for its own compiler options (`noUncheckedIndexedAccess` off), the app's are
 * stricter. So the app's `paths` name the kit's declarations instead, emitted here with the kit's
 * own tsconfig into packages/kit/node_modules/.cache/penguin-kit-types — inside the kit's tree,
 * so the declarations resolve the kit's own dependencies (Base UI, Lucide) as the source does.
 * Emitted again only when a file under packages/kit/src is newer than the last emit, and without
 * checking the kit's code, which takes most of the time: `pnpm --filter @prismshadow/penguin-kit
 * typecheck` does that.
 *
 * What says nothing to a reader goes, as in the file an Agent reads while it writes a page:
 * packages/kit/scripts/lean-types.mjs.
 *
 *   node scripts/gen-kit-types.mjs [--force]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leanTypes } from "../../kit/scripts/lean-types.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, "../../kit");
const out = path.join(kit, "node_modules/.cache/penguin-kit-types");
const stamp = path.join(out, "src/index.d.ts");

function newest(dir) {
  let latest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    latest = Math.max(latest, entry.isDirectory() ? newest(full) : fs.statSync(full).mtimeMs);
  }
  return latest;
}

const fresh =
  !process.argv.includes("--force") &&
  fs.existsSync(stamp) &&
  fs.statSync(stamp).mtimeMs >=
    Math.max(
      newest(path.join(kit, "src")),
      fs.statSync(path.join(kit, "tsconfig.json")).mtimeMs,
      fs.statSync(fileURLToPath(import.meta.url)).mtimeMs,
      fs.statSync(path.join(kit, "scripts/lean-types.mjs")).mtimeMs,
    );

if (!fresh) {
  const kitRequire = createRequire(path.join(kit, "package.json"));
  const tsc = kitRequire.resolve("typescript/bin/tsc");
  fs.rmSync(out, { recursive: true, force: true });
  const run = spawnSync(
    process.execPath,
    [
      tsc,
      "-p",
      path.join(kit, "tsconfig.json"),
      // Said, since a source that names the kit itself (src/workbench/) leaves it open.
      "--rootDir",
      kit,
      "--noEmit",
      "false",
      "--emitDeclarationOnly",
      "--noCheck",
      "--declaration",
      "--declarationMap",
      "false",
      "--sourceMap",
      "false",
      "--outDir",
      out,
    ],
    { stdio: "inherit" },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
  const ts = kitRequire("typescript");
  for (const name of fs.readdirSync(path.join(out, "src"), { recursive: true })) {
    if (!name.endsWith(".d.ts")) continue;
    const file = path.join(out, "src", name);
    fs.writeFileSync(file, leanTypes(ts, fs.readFileSync(file, "utf8")));
  }
  // The stamp must post-date every source file read, including one edited during the emit.
  const now = new Date();
  fs.utimesSync(stamp, now, now);
  console.log("gen-kit-types: wrote the kit's declarations");
}
