/**
 * Shared Vitest configuration helpers and dynamic workspace source alias discovery.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export interface Alias {
  find: string | RegExp;
  replacement: string;
}

const defaultRootUrl = new URL("../../../", import.meta.url);
const DEFAULT_REPO_ROOT = fileURLToPath(defaultRootUrl);
const NO_FSYNC_SETUP = fileURLToPath(new URL("./setup/no-fsync.ts", import.meta.url));

const fromRepo = (rel: string, repoRoot = DEFAULT_REPO_ROOT): string => join(repoRoot, rel);

/**
 * Map a workspace library package (or one subpath file) to its TypeScript sources.
 * Use ONLY for undeclared test-only siblings (where adding a package.json edge would
 * create a pnpm cycle) or to keep a shared runtime identity (such as HttpError) on one
 * module graph when an aliased sibling pulls it from source under `injectWorkspacePackages`.
 */
export function libraryAlias(
  domain: string,
  subpath?: string,
  repoRoot = DEFAULT_REPO_ROOT,
): Alias {
  const pkg = `@prismshadow/penguin-library-${domain}`;
  if (subpath === undefined) {
    return { find: pkg, replacement: fromRepo(`library/${domain}/src`, repoRoot) };
  }
  return {
    find: `${pkg}/${subpath}`,
    replacement: fromRepo(`library/${domain}/src/${subpath}.ts`, repoRoot),
  };
}

/** Map a workspace package (or subpath) relative to the repo root to its TypeScript sources. */
export function workspaceAlias(
  find: string | RegExp,
  relFromRoot: string,
  repoRoot = DEFAULT_REPO_ROOT,
): Alias {
  return { find, replacement: fromRepo(relFromRoot, repoRoot) };
}

/** Core subpaths that do not mirror their path under `packages/core/src/`. */
const CORE_NON_MIRRORING_SUBPATHS: Readonly<Record<string, string>> = {
  "plugin-index": "plugin/index-document",
  "usage-cost": "state/usage-cost",
  "pricing-table": "state/pricing-table",
  "model-connection": "state/model-connection",
  "plugin-categories": "plugin/category-manifest",
  "context-limits": "llm/context-limits",
  "model-registry": "llm/model-registry",
  state: "state/index",
  "plugin-host": "plugin/host",
  "atomic-write": "internal/atomic-write",
  version: "internal/version",
};

/**
 * Dynamically discover every workspace `library/*` package (plus `core`, `hmr`, `ui`,
 * `theme-pack`, and `testing`) and map them to their TypeScript sources so `packages/server`
 * keeps one module registry under `injectWorkspacePackages: true` without manual lists.
 */
export function serverWorkspaceAliases(repoRoot = DEFAULT_REPO_ROOT): Alias[] {
  const aliases: Alias[] = [
    ...Object.entries(CORE_NON_MIRRORING_SUBPATHS).map(([key, file]) => ({
      find: `@prismshadow/penguin-core/${key}`,
      replacement: fromRepo(`packages/core/src/${file}.ts`, repoRoot),
    })),
    { find: "@prismshadow/penguin-core", replacement: fromRepo("packages/core/src", repoRoot) },
    { find: "@prismshadow/penguin-hmr", replacement: fromRepo("packages/hmr/src", repoRoot) },
    {
      find: "@prismshadow/penguin-ui/chat-markdown",
      replacement: fromRepo("packages/ui/src/markdown/index.ts", repoRoot),
    },
    {
      find: "@prismshadow/penguin-ui/pack-rules",
      replacement: fromRepo("packages/ui/src/testing/pack-rules.ts", repoRoot),
    },
    { find: "@prismshadow/penguin-ui", replacement: fromRepo("packages/ui/src", repoRoot) },
    {
      find: "@prismshadow/penguin-theme-pack",
      replacement: fromRepo("packages/theme-pack/src", repoRoot),
    },
  ];

  const libDir = join(repoRoot, "library");
  if (existsSync(libDir)) {
    const domains = readdirSync(libDir, { withFileTypes: true })
      .filter((ent) => ent.isDirectory() && existsSync(join(libDir, ent.name, "package.json")))
      .map((ent) => ent.name)
      .sort();

    // Exact regex matches for packages that export only `.` and `./types` (e.g. principal) or
    // whose directory name is a prefix of another library (e.g. `agent` vs `agent-api`) must
    // precede shorter prefixes so Vite never swallows sibling names.
    domains.sort((a, b) => b.length - a.length || a.localeCompare(b));

    for (const domain of domains) {
      const srcDir = join(libDir, domain, "src");
      if (!existsSync(srcDir)) continue;
      const pkg = JSON.parse(readFileSync(join(libDir, domain, "package.json"), "utf8")) as {
        name?: string;
        exports?: Record<string, unknown>;
      };
      if (!pkg.name) continue;
      const hasSubpaths = Object.keys(pkg.exports ?? {}).some(
        (key) => key !== "." && key !== "./package.json",
      );
      if (domain === "principal") {
        aliases.push({
          find: new RegExp(`^${pkg.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
          replacement: join(srcDir, "index.ts"),
        });
      } else if (hasSubpaths || existsSync(join(srcDir, "index.ts"))) {
        aliases.push({
          find: pkg.name,
          replacement: srcDir,
        });
      }
    }
  }

  return aliases;
}

export interface LibraryVitestOptions {
  aliases?: Alias[];
  setupFiles?: string[];
  /**
   * Exclude `src/web/**` (the web half runs in `packages/web/vitest.config.ts`).
   * Set to `false` only for pure-Node libraries without a web half (`db`, `http`, `platform`).
   */
  excludeWeb?: boolean;
  /**
   * Isolate module registries between files. Defaults to `false` (with `restoreMocks: true`)
   * so pure suites reuse one worker module graph; set `true` only when a file calls `vi.mock`.
   */
  isolate?: boolean;
}

/**
 * Shared Vitest config for `library/*` Node suites:
 * - Uniform Windows CI deadlines and single test retry; POSIX keeps fast 5s/10s defaults.
 * - Shares one worker module registry (`isolate: false`, `restoreMocks: true`) unless opted out.
 * - Excludes `src/web/**` by default so web tests run under `packages/web/vitest.config.ts`.
 */
export function libraryVitestConfig(opts: LibraryVitestOptions = {}) {
  return defineConfig({
    ...(opts.aliases && opts.aliases.length > 0 ? { resolve: { alias: opts.aliases } } : {}),
    test: {
      environment: "node",
      isolate: opts.isolate ?? false,
      restoreMocks: true,
      testTimeout: process.platform === "win32" ? 60_000 : 5_000,
      hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
      retry: process.platform === "win32" ? 1 : 0,
      setupFiles: [NO_FSYNC_SETUP, ...(opts.setupFiles ?? [])],
      ...(opts.excludeWeb === false ? {} : { exclude: [...configDefaults.exclude, "src/web/**"] }),
    },
  });
}
