/**
 * A JavaScript-only build (PENGUIN_BUILD_JS_ONLY=1) makes no type declarations, in any package,
 * and what a build step reads of another package's types it reads from the sources.
 *
 * - Given any package of the workspace, a new one included, when the variable is set, then none
 *   of its tsup builds makes declarations. One package that does costs an app build a minute or
 *   more, and everything that depends on it waits.
 * - Given the variable is not set, then every package whose `exports` name declarations under
 *   `dist/` builds them: publishing and typecheck need them.
 * - Given a package that builds with something else, then its build line does not call `tsc`.
 * - Given a package whose build writes an interface table or docs, then its build line runs
 *   scripts/penguin-kit.mjs or scripts/gen-ifaces.mjs with an `--out`. Core's own `pek` reads the
 *   declarations of a build, which there may be none of, and keeps no record of what it read.
 * - Given a library's tsup config, when it is loaded, then the library's `dist/` stays as it was.
 * - Given a package with sources and no declarations on disk, when another package's types are
 *   read, then they are the sources' types, its own imports included.
 * - Given declarations an earlier build left, then they are not what is read, and a declaration
 *   whose source is gone is not there.
 * - Given an export whose source cannot be found, then reading stops and names the export.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTypesFromSources, workspacePackages } from "../lib/workspace-types.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const packages = ["packages", "library", "plugins"].flatMap((parent) =>
  fs
    .readdirSync(path.join(ROOT, parent))
    .map((name) => `${parent}/${name}`)
    .filter((dir) => fs.existsSync(path.join(ROOT, dir, "package.json")))
    .map((dir) => ({
      dir,
      manifest: JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8")),
      tsup: fs.existsSync(path.join(ROOT, dir, "tsup.config.ts")),
    })),
);
const built = packages.filter((pkg) => pkg.tsup).map((pkg) => pkg.dir);

/**
 * The directories whose tsup config, loaded with `env`, has a build that makes declarations. Each is
 * loaded as tsup loads it, from its own directory: a library's reads the package it stands in.
 */
function buildsDeclarations(env, dirs = built) {
  const script = `
    import { createRequire } from "node:module";
    import path from "node:path";
    const found = [];
    for (const dir of ${JSON.stringify(dirs)}) {
      process.chdir(path.join(${JSON.stringify(ROOT)}, dir));
      const tsup = createRequire(path.resolve("package.json")).resolve("tsup");
      const { bundleRequire } = createRequire(tsup)("bundle-require");
      const { mod } = await bundleRequire({ filepath: path.resolve("tsup.config.ts") });
      const config = mod.default;
      const configs = [typeof config === "function" ? await config({}) : config].flat();
      if (configs.some((c) => c.dts || c.experimentalDts)) found.push(dir);
    }
    console.log(JSON.stringify(found));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PENGUIN_BUILD_JS_ONLY: "", ...env },
  });
  return JSON.parse(out.trim().split("\n").at(-1));
}

const namesDeclarations = (value) =>
  typeof value === "string"
    ? /^\.\/dist\/.*\.d\.m?ts$/.test(value)
    : value !== null && typeof value === "object" && Object.values(value).some(namesDeclarations);

test("no package makes declarations in a JavaScript-only build", () => {
  assert.ok(built.length > 40, `only ${built.length} tsup configs found`);
  assert.deepEqual(
    buildsDeclarations({ PENGUIN_BUILD_JS_ONLY: "1" }),
    [],
    "these tsup configs ignore PENGUIN_BUILD_JS_ONLY: spread declarations() from scripts/declarations.mjs into them",
  );
});

test("a full build makes the declarations every package exports", () => {
  const exporting = packages
    .filter(({ tsup, manifest }) => tsup && namesDeclarations(manifest.exports ?? null))
    .map((pkg) => pkg.dir);
  const making = buildsDeclarations({});
  assert.deepEqual(
    exporting.filter((dir) => !making.includes(dir)),
    [],
  );
});

test("no build line calls tsc", () => {
  const calling = packages.filter(({ manifest }) => /\btsc\b/.test(manifest.scripts?.build ?? ""));
  assert.deepEqual(
    calling.map((pkg) => pkg.dir),
    [],
  );
});

test("every build line makes its tables from the sources", () => {
  const steps = packages.flatMap(({ dir, manifest }) =>
    (manifest.scripts?.build ?? "").split("&&").map((step) => [dir, step.trim()]),
  );
  const making = steps.filter(([, step]) => /\b(?:pek|penguin-kit|gen-ifaces)\b/.test(step));
  assert.ok(making.length > 40, `only ${making.length} table and docs steps found`);
  assert.deepEqual(
    making.filter(
      ([, step]) =>
        !/^node \.\.\/\.\.\/scripts\/(?:penguin-kit|gen-ifaces)\.mjs .* --out \S+/.test(step),
    ),
    [],
  );
});

test("loading a library's build settings removes nothing it built", () => {
  const dist = path.join(ROOT, "library", "scope", "dist");
  const there = fs.existsSync(dist);
  const probe = path.join(dist, `probe-${process.pid}.txt`);
  fs.mkdirSync(dist, { recursive: true });
  try {
    fs.writeFileSync(probe, "");
    assert.deepEqual(buildsDeclarations({}, ["library/scope"]), ["library/scope"]);
    assert.ok(fs.existsSync(probe));
  } finally {
    fs.rmSync(probe, { force: true });
    if (!there) fs.rmSync(dist, { recursive: true, force: true });
  }
});

const temps = [];
after(() => temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** A workspace in a temp directory: `packages/lib` and `plugins/user`, which depends on it. */
function workspace(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workspace-types-")));
  temps.push(root);
  const all = {
    "packages/lib/package.json": JSON.stringify({
      name: "@example/lib",
      exports: {
        ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
        "./units": { types: "./dist/units.d.ts", import: "./dist/units.js" },
      },
    }),
    "packages/lib/src/index.ts":
      'import { size } from "./units/index.js";\nexport const box = { size };\n',
    "packages/lib/src/units/index.ts": "export const size = 5 as const;\nconst hidden = 1;\n",
    "library/.keep": "",
    "plugins/user/package.json": JSON.stringify({ name: "@example/user" }),
    "plugins/user/index.ts":
      'import { box } from "@example/lib";\nimport * as units from "@example/lib/units";\nexport const a = box.size;\nexport type B = keyof typeof units;\nexport const b = null! as B;\n',
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  fs.mkdirSync(path.join(root, "plugins/user/node_modules/@example"), { recursive: true });
  fs.symlinkSync(
    path.join(root, "packages/lib"),
    path.join(root, "plugins/user/node_modules/@example/lib"),
    "junction",
  );
  return root;
}

/** The types of `plugins/user/index.ts`'s constants, by a TypeScript of its own. */
function typesOf(root) {
  const require = createRequire(path.join(ROOT, "package.json"));
  delete require.cache[require.resolve("typescript")];
  const ts = require("typescript");
  readTypesFromSources(ts, workspacePackages(root));
  const file = path.join(root, "plugins/user/index.ts");
  const program = ts.createProgram([file], {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noLib: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  return Object.fromEntries(
    checker
      .getExportsOfModule(checker.getSymbolAtLocation(source))
      .filter((symbol) => symbol.valueDeclaration !== undefined)
      .map((symbol) => [
        symbol.getName(),
        checker.typeToString(checker.getTypeOfSymbolAtLocation(symbol, source)),
      ]),
  );
}

test("another package's types come from its sources when nothing was built", () => {
  assert.deepEqual(typesOf(workspace({})), { a: "5", b: '"size"' });
});

test("declarations an earlier build left are not read", () => {
  const root = workspace({
    "packages/lib/dist/index.d.ts":
      'export { gone } from "./gone.js";\nexport declare const box: { size: string };\n',
    "packages/lib/dist/gone.d.ts": "export declare const gone: 1;\n",
    "packages/lib/dist/units.d.ts": "export declare const old: 1;\n",
  });
  assert.deepEqual(typesOf(root), { a: "5", b: '"size"' });
});

test("an export without a source is named", () => {
  const root = workspace({
    "packages/lib/package.json": JSON.stringify({
      name: "@example/lib",
      exports: { "./lost": { types: "./dist/lost.d.ts" } },
    }),
  });
  assert.throws(() => typesOf(root), /@example\/lib exports dist\/lost\.d\.ts/);
});
