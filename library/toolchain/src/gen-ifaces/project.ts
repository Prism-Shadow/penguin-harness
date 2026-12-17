import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type ts from "typescript";
import { UsageError } from "../kit-context.js";
import type { NameResolvers, Ts } from "./types.js";

/**
 * The compiler: the invoking package's own `typescript` first — a plugin lists it in its
 * devDependencies, and its table should come from the compiler its sources are written for —
 * then the one core resolves (its devDependency inside this repository). Only "not found"
 * moves on to the next place; a typescript that fails to load is that failure.
 */
export function loadTypeScript(): Ts {
  for (const from of [path.join(process.cwd(), "package.json"), import.meta.url]) {
    try {
      return createRequire(from)("typescript") as Ts;
    } catch (err) {
      if ((err as { code?: string } | null)?.code !== "MODULE_NOT_FOUND") throw err;
    }
  }
  throw new UsageError(
    "gen-ifaces: cannot find the `typescript` package; add it to this package's devDependencies",
  );
}

/** Read all inputs before creating a single compiler graph for this output table. */
export function readInterfaceProject(
  tsMod: Ts,
  projects: readonly string[],
): { rootNames: string[]; options: ts.CompilerOptions } {
  const configs = projects.map((project) => {
    const configPath = path.resolve(project);
    const parsed = tsMod.getParsedCommandLineOfConfigFile(
      configPath,
      {},
      {
        ...tsMod.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw new Error(tsMod.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
        },
      },
    );
    if (!parsed) {
      throw new Error(`gen-ifaces: failed to parse ${configPath}`);
    }
    if (parsed.errors.length) {
      throw new Error(
        tsMod.formatDiagnostics(parsed.errors, {
          getCanonicalFileName: (file) => file,
          getCurrentDirectory: () => process.cwd(),
          getNewLine: () => "\n",
        }),
      );
    }
    return { configPath, parsed };
  });
  const options: ts.CompilerOptions = { ...configs[0]!.parsed.options, noEmit: true };
  const paths: Record<string, string[]> = {};
  // These options determine a type's meaning. Combining projects must not silently
  // select a different meaning according to their command-line order.
  const semanticOptions = [
    "target",
    "module",
    "moduleResolution",
    "strict",
    "strictNullChecks",
    "strictFunctionTypes",
    "exactOptionalPropertyTypes",
    "experimentalDecorators",
    "useDefineForClassFields",
    "jsx",
  ] as const;
  for (const { configPath, parsed } of configs) {
    for (const key of semanticOptions) {
      const value = parsed.options[key];
      if (value === undefined) continue;
      if (options[key] !== undefined && options[key] !== value) {
        throw new Error(`gen-ifaces: conflicting ${key} in ${configPath}; use one target tsconfig`);
      }
      (options as Record<string, unknown>)[key] = value;
    }
    for (const [key, values] of Object.entries(parsed.options.paths ?? {})) {
      const base =
        parsed.options.baseUrl ??
        (parsed.options.pathsBasePath as string | undefined) ??
        path.dirname(configPath);
      const targets = values.map((value) => path.resolve(base, value));
      if (paths[key] && JSON.stringify(paths[key]) !== JSON.stringify(targets)) {
        throw new Error(
          `gen-ifaces: conflicting paths for '${key}' in ${configPath}; use one target tsconfig`,
        );
      }
      paths[key] = targets;
    }
  }
  if (Object.keys(paths).length) options.paths = paths;
  for (const key of ["lib", "types"] as const) {
    if (configs.some(({ parsed }) => parsed.options[key] !== undefined)) {
      options[key] = [...new Set(configs.flatMap(({ parsed }) => parsed.options[key] ?? []))];
    }
  }
  return {
    rootNames: [...new Set(configs.flatMap(({ parsed }) => parsed.fileNames))],
    options,
  };
}

export function createNameResolvers(): NameResolvers {
  /** The name in the package.json nearest above `fileName` (null when there is none). */
  const packageNames = new Map<string, string | null>();
  function packageNameOf(fileName: string): string | null {
    for (let dir = path.dirname(fileName); ;) {
      if (packageNames.has(dir)) return packageNames.get(dir) ?? null;
      const file = path.join(dir, "package.json");
      if (fs.existsSync(file)) {
        const name = (JSON.parse(fs.readFileSync(file, "utf8")) as { name?: string }).name ?? null;
        packageNames.set(dir, name);
        return name;
      }
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  }

  /** module name for a source file: nearest module.json's name, else nearest package.json's name. */
  const moduleNameCache = new Map<string, string>();
  function moduleNameOf(fileName: string): string {
    let dir = path.dirname(fileName);
    if (moduleNameCache.has(dir)) return moduleNameCache.get(dir)!;
    const start = dir;
    for (;;) {
      // A module's name is the `name` of the defineModule({...}) literal in its module.ts;
      // a plugin package's classes are keyed by the package name (the table it ships is
      // generated over its own tsconfig, so the key only has to agree within it).
      const mts = path.join(dir, "module.ts");
      if (fs.existsSync(mts)) {
        const m =
          /(?:defineModule|manifestOf|@Module|@Component)\(\s*\{\s*"?name"?:\s*"([^"]+)"/.exec(
            fs.readFileSync(mts, "utf8"),
          );
        if (m) {
          moduleNameCache.set(start, m[1]!);
          return m[1]!;
        }
      }
      const pkg = path.join(dir, "package.json");
      if (fs.existsSync(pkg)) {
        const name = (JSON.parse(fs.readFileSync(pkg, "utf8")) as { name: string }).name;
        moduleNameCache.set(start, name);
        return name;
      }
      const parent = path.dirname(dir);
      if (parent === dir) throw new Error(`no module.json or package.json above ${fileName}`);
      dir = parent;
    }
  }

  /**
   * The package a declaration belongs to — the second half of an opaque identity. A
   * by-name comparison is only safe when the name is qualified by who declared it: two
   * packages may both declare a `Resources`, and they must not match.
   */
  const packageCache = new Map<string, string>();
  function packageOf(fileName: string): string {
    if (/\/lib\.[\w.]+\.d\.ts$/.test(fileName)) return "lib";
    // pnpm nests `node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/…`: the LAST segment names the package.
    const segments = [...fileName.matchAll(/node_modules\/(@[^/]+\/[^/]+|[^/@.][^/]*)/g)];
    if (segments.length > 0) return segments[segments.length - 1]![1]!;
    let dir = path.dirname(fileName);
    for (;;) {
      if (packageCache.has(dir)) return packageCache.get(dir)!;
      const pkg = path.join(dir, "package.json");
      if (fs.existsSync(pkg)) {
        const name = (JSON.parse(fs.readFileSync(pkg, "utf8")) as { name: string }).name;
        packageCache.set(dir, name);
        return name;
      }
      const parent = path.dirname(dir);
      if (parent === dir) return "?";
      dir = parent;
    }
  }

  return { packageNameOf, moduleNameOf, packageOf };
}
