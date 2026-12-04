#!/usr/bin/env node
/**
 * The `library/*` packages' `exports`, checked against what the build produced and what the
 * sources import.
 *
 * The server's bundle inlines these packages and its tsconfig `paths` map them to `src/`, so
 * neither CI's build nor its tests resolve a package through its `exports`; only a process that
 * does (the dev server under tsx, a consumer of the tarball) hits a gap, as
 * ERR_PACKAGE_PATH_NOT_EXPORTED or a missing dist file. So:
 *
 * 1. Every file an `exports` entry names exists, for each package that has been built (a package
 *    with no `dist/` was not part of this build and is skipped).
 * 2. Every `@prismshadow/penguin-library-*` subpath that `packages/*` or `library/*` sources
 *    import is exported by that package.
 *
 * Run after the build. Usage: node scripts/check-library-exports.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const libRoot = join(root, "library");

const packages = new Map(); // package name -> { dir, exports }
for (const d of readdirSync(libRoot)) {
  const file = join(libRoot, d, "package.json");
  if (!existsSync(file)) continue;
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  packages.set(pkg.name, { dir: join(libRoot, d), exports: pkg.exports ?? {} });
}

/** Every file path an exports value names, through any depth of conditions. */
const targets = (v) =>
  typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(targets) : [];

const failures = [];

for (const [name, { dir, exports }] of packages) {
  if (!existsSync(join(dir, "dist"))) continue;
  for (const [key, value] of Object.entries(exports)) {
    for (const t of targets(value)) {
      if (t.includes("*")) continue;
      if (!existsSync(join(dir, t)))
        failures.push(
          `${name} exports "${key}" -> ${t}, which does not exist (missing build entry?)`,
        );
    }
  }
}

const exported = (exports, sub) =>
  Object.keys(exports).some(
    (k) =>
      k === sub ||
      (k.includes("*") &&
        new RegExp(`^${k.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace("*", ".+")}$`).test(sub)),
  );

function* sources(dir) {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === "dist") continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (/\.(?:ts|tsx|mts|js|mjs)$/.test(e) && !e.endsWith(".d.ts")) yield p;
  }
}

const importRe = /["'](@prismshadow\/penguin-library-[a-z0-9-]+)(\/[^"']+)?["']/g;
const scan = [];
for (const top of ["packages", "library"]) {
  for (const d of readdirSync(join(root, top))) {
    const src = join(root, top, d, "src");
    if (existsSync(src)) scan.push(src);
  }
}
const seen = new Set();
for (const src of scan) {
  for (const file of sources(src)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(importRe)) {
      const pkg = packages.get(m[1]);
      if (!pkg || !m[2]) continue;
      const sub = `.${m[2]}`;
      const key = `${file}\0${m[0]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!exported(pkg.exports, sub))
        failures.push(
          `${file.slice(root.length + 1)} imports ${m[1]}${m[2]}, which the package does not export`,
        );
    }
  }
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log(`ok   ${packages.size} library packages: exports built, imported subpaths exported`);
