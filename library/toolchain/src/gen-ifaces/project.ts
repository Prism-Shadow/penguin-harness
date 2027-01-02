import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type ts from "typescript";
import { UsageError } from "../kit-context.js";
import { namespaceForPackage } from "./namespace.js";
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

  /**
   * The declaring package of a file — normalized across relative, package, and symlinked paths.
   */
  const packageCache = new Map<string, string>();
  function packageOf(fileName: string): string {
    const normalized = fileName.split(path.sep).join("/");
    if (/\/lib\.[\w.]+\.d\.ts$/.test(normalized)) return "lib";
    // pnpm nests `node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/…`: the LAST segment names the package.
    const segments = [...normalized.matchAll(/node_modules\/(@[^/]+\/[^/]+|[^/@.][^/]*)/g)];
    if (segments.length > 0) return segments[segments.length - 1]![1]!;
    let dir = path.dirname(path.resolve(fileName));
    const visited: string[] = [];
    for (;;) {
      if (packageCache.has(dir)) {
        const hit = packageCache.get(dir)!;
        for (const d of visited) packageCache.set(d, hit);
        return hit;
      }
      visited.push(dir);
      const pkg = path.join(dir, "package.json");
      if (fs.existsSync(pkg)) {
        const name = (JSON.parse(fs.readFileSync(pkg, "utf8")) as { name?: string }).name ?? "?";
        for (const d of visited) packageCache.set(d, name);
        return name;
      }
      const parent = path.dirname(dir);
      if (parent === dir) return "?";
      dir = parent;
    }
  }

  /** Build-owned wire namespace for a declaring file. */
  function namespaceOf(fileName: string): string {
    const pkg = packageOf(fileName);
    if (pkg === "?") throw new Error(`no package.json above ${fileName}`);
    return namespaceForPackage(pkg);
  }

  return { packageNameOf, namespaceOf, packageOf };
}
