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
 * An agent reads these files too, while it writes a page, so what says nothing goes: the names a
 * component takes out of its props (`{ className, ...props }: Props` is written `props: Props`, the
 * names stand in the type), a type's default arguments, three of each four spaces of indentation.
 * The types are the same.
 *
 *   node scripts/gen-kit-types.mjs [--force]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

/** The defaults of React.ReactElement, which the emit spells out. */
const DEFAULT_ELEMENT =
  /\bReactElement<unknown, string \| (?:React|import\("react"\))\.JSXElementConstructor<any>>/g;

/** One declaration file without what says nothing to a reader. */
function lean(ts, file) {
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const cuts = [];
  const visit = (node) => {
    if (ts.isParameter(node) && !ts.isIdentifier(node.name)) {
      const taken = node.parent.parameters.map((other) => other.name.getText(source));
      let name = "props";
      while (taken.includes(name)) name += "_";
      cuts.push([node.name.getStart(source), node.name.end, name]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  let out = text;
  for (const [start, end, name] of cuts.reverse())
    out = out.slice(0, start) + name + out.slice(end);
  out = out
    .replace(DEFAULT_ELEMENT, "ReactElement")
    .replace(/^(?: {4})+/gm, (spaces) => "\t".repeat(spaces.length / 4));
  fs.writeFileSync(file, out);
}

const fresh =
  !process.argv.includes("--force") &&
  fs.existsSync(stamp) &&
  fs.statSync(stamp).mtimeMs >=
    Math.max(
      newest(path.join(kit, "src")),
      fs.statSync(path.join(kit, "tsconfig.json")).mtimeMs,
      fs.statSync(fileURLToPath(import.meta.url)).mtimeMs,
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
  for (const file of fs.readdirSync(path.join(out, "src"), { recursive: true }))
    if (file.endsWith(".d.ts")) lean(ts, path.join(out, "src", file));
  // The stamp must post-date every source file read, including one edited during the emit.
  const now = new Date();
  fs.utimesSync(stamp, now, now);
  console.log("gen-kit-types: wrote the kit's declarations");
}
