/**
 * Web module boundaries (test/web-modules.ts): outside code — app sources and the app's tests
 * alike — reaches a module only through its entry; a module's own files, its tests included,
 * import only their directory, packages, and the dependencies the manifest declares; and the
 * app dictionaries provide each module's copy in both languages.
 *
 * A module lives under `src/features/<name>/` or, when the manifest gives an `externalRoot`, in
 * a domain package's web half the app compiles in; its files are keyed `external/<name>/…` and
 * the package face (`@prismshadow/penguin-library-<name>/web`) resolves to its entry, so the
 * same rules read one graph over both kinds.
 *
 * References are read with TypeScript's own pre-processor (static imports, re-exports,
 * `import type`, dynamic `import()`), plus the two forms it does not see: `vi.mock("…")` and
 * `new URL("…", import.meta.url)` (how a worker is loaded). A failure lists every offending
 * `file → specifier` pair.
 */
import { describe, expect, it } from "vitest";
import { existsSync, globSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import config from "../vitest.config";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { WEB_MODULES } from "./web-modules";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const TESTS = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Dictionaries that may mount a module's `strings.ts` fragment. */
const APP_DICTIONARIES = new Set(["lib/strings", "lib/strings-en"]);

/**
 * The composition root and its test, which list each module's class (`module.ts`) to boot the
 * tree; nothing else may import one (module-boundaries.test.ts).
 */
const COMPOSITION_ROOTS = new Set(["web-root", "../test/web-root.test"]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** A path relative to src/, slash-separated, without extension: `features/terminal/index`. */
function srcKey(path: string): string {
  return relative(SRC, path)
    .split(sep)
    .join("/")
    .replace(/\.tsx?$/, "");
}

/** A file of an external module root, keyed like a src path under `external/<name>/`; a file
 *  the resolution lands on outside the root keeps its own path (src-relative inside src,
 *  repo-relative elsewhere), so an escaped import cannot wear the module's prefix. */
function externalKey(root: string, path: string, name: string): string {
  const rel = relative(root, path);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    const anchor = path.startsWith(SRC) ? SRC : REPO_ROOT;
    return relative(anchor, path)
      .split(sep)
      .join("/")
      .replace(/\.tsx?$/, "");
  }
  return `external/${name}/${rel
    .split(sep)
    .join("/")
    .replace(/\.tsx?$/, "")}`;
}

/** Where an external module's files live, by module name. */
const EXTERNAL_ROOTS = new Map(
  WEB_MODULES.filter((m) => m.externalRoot !== undefined).map((m) => [
    m.name,
    join(REPO_ROOT, m.externalRoot!),
  ]),
);

/** Resolves a relative specifier to its src key; `null` for packages. */
function resolveSpecifier(from: string, specifier: string, external?: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier.replace(/\.js$/, ""));
  const root = external === undefined ? SRC : EXTERNAL_ROOTS.get(external)!;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return external === undefined ? srcKey(candidate) : externalKey(root, candidate, external);
    }
  }
  // An unresolvable import (a stylesheet, say) still names where it points.
  return external === undefined ? srcKey(base) : externalKey(root, base, external);
}

/**
 * The src key a bare package specifier lands on when it names one of the graph's own surfaces:
 * the internal hub, or an external module's `./web` face — its entry, or a `./web/*` subpath
 * (the package manifest's deep export) resolved against the half's root. `null` for every
 * other package.
 */
function packageKey(specifier: string): string | null {
  if (specifier === "@prismshadow/penguin-web/internal") return "internal";
  const face = /^@prismshadow\/penguin-library-([^/]+)\/web(?:\/(.+))?$/.exec(specifier);
  if (face !== null && EXTERNAL_ROOTS.has(face[1]!)) {
    const name = face[1]!;
    const sub = face[2]?.replace(/\.js$/, "");
    if (sub === undefined) return `external/${name}/index`;
    const root = EXTERNAL_ROOTS.get(name)!;
    const base = join(root, sub);
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      join(base, "index.ts"),
      join(base, "index.tsx"),
    ]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return externalKey(root, candidate, name);
      }
    }
    return null;
  }
  return null;
}

interface Reference {
  specifier: string;
  target: string | null;
}

function referencesOf(file: string, external?: string): Reference[] {
  const text = readFileSync(file, "utf8");
  const specifiers = ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName);
  for (const m of text.matchAll(/\bvi\.mock\(\s*["'`]([^"'`]+)["'`]/g)) specifiers.push(m[1]!);
  for (const m of text.matchAll(/new URL\(\s*["'`]([^"'`]+)["'`]\s*,\s*import\.meta\.url/g)) {
    specifiers.push(m[1]!);
  }
  return specifiers.map((specifier) => ({
    specifier,
    target: packageKey(specifier) ?? resolveSpecifier(file, specifier, external),
  }));
}

/** Every app source and app test, parsed once: src key → what it references. */
const GRAPH = new Map<string, Reference[]>(
  [...sourceFiles(SRC), ...sourceFiles(TESTS)].map((file) => [srcKey(file), referencesOf(file)]),
);
/** Each external module's own graph, keyed under `external/<name>/`. */
for (const [name, root] of EXTERNAL_ROOTS) {
  for (const file of sourceFiles(root)) {
    GRAPH.set(externalKey(root, file, name), referencesOf(file, name));
  }
}

/** The suites under `dir`, and those of them that vitest.config.ts would never run. */
const testFiles = (dir: string) => sourceFiles(dir).filter((f) => /\.test\.tsx?$/.test(f));
const WEB = dirname(SRC);
const FOUND = new Set(globSync(config.test!.include!, { cwd: WEB }).map((f) => resolve(WEB, f)));
const unfound = (tests: string[]) =>
  tests.filter((f) => !FOUND.has(f)).map((f) => relative(WEB, f));

describe("web modules", () => {
  it("vitest.config.ts runs every suite of the app", () => {
    // The Base UI patches have a config of their own (vitest.patches.config.ts).
    const tests = testFiles(TESTS).filter((f) => !f.includes(`${sep}base-ui-patches${sep}`));
    expect(unfound(tests)).toEqual([]);
  });

  for (const m of WEB_MODULES) {
    const dir = m.externalRoot === undefined ? `features/${m.name}/` : `external/${m.name}/`;
    const entry = `${dir}index`;
    const fragment = `${dir}strings`;
    const rootDir =
      m.externalRoot === undefined ? join(SRC, `features/${m.name}`) : EXTERNAL_ROOTS.get(m.name)!;

    it(`the ${m.name} module has an entry, a kernel module and discoverable unit tests`, () => {
      expect(existsSync(join(rootDir, "index.ts")), `${entry}.ts`).toBe(true);
      expect(existsSync(join(rootDir, "module.ts")), `${dir}module.ts`).toBe(true);
      const tests = testFiles(join(rootDir, "test"));
      expect(tests, `${dir}test/`).not.toEqual([]);
      expect(unfound(tests), "vitest.config.ts includes them").toEqual([]);
    });

    it(`the app dictionaries provide the ${m.name} module's copy in both languages`, () => {
      // Dictionary extraction is independent of booting the kernel module tree.
      const chinese = (zh as Record<string, unknown>)[m.name];
      const english = (en as Record<string, unknown>)[m.name];
      expect(chinese).toBeDefined();
      expect(english).toBeDefined();
      expect(Object.keys(english as object).sort()).toEqual(Object.keys(chinese as object).sort());
    });

    it(`the ${m.name} module is reached only through its entry`, () => {
      const violations: string[] = [];
      for (const [from, refs] of GRAPH) {
        if (from.startsWith(dir)) continue;
        if (
          [
            "../test/terminal-links.test",
            "../test/terminal-touch-keys.test",
            "../test/terminal-touch.test",
          ].includes(from)
        )
          continue;
        for (const { specifier, target } of refs) {
          if (target === null || !target.startsWith(dir) || target === entry) continue;
          if (target === fragment && APP_DICTIONARIES.has(from)) continue;
          if (target === `${dir}module` && COMPOSITION_ROOTS.has(from)) continue;
          violations.push(`${from} → ${specifier}`);
        }
      }
      expect(violations).toEqual([]);
    });

    it(`the ${m.name} module imports only its own files, packages and declared dependencies`, () => {
      const allowed = (target: string) =>
        target.startsWith(dir) ||
        m.dependsOn.some((dep) => (dep.endsWith("/") ? target.startsWith(dep) : target === dep));
      const violations: string[] = [];
      for (const [from, refs] of GRAPH) {
        if (!from.startsWith(dir)) continue;
        for (const { specifier, target } of refs) {
          if (target !== null && !allowed(target)) violations.push(`${from} → ${specifier}`);
        }
      }
      expect(violations).toEqual([]);
    });
  }
});
