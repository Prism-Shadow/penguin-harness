import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig, type Alias } from "vitest/config";

const rootUrl = new URL("./", import.meta.url);
const fromRoot = (rel: string): string => fileURLToPath(new URL(rel, rootUrl));

/**
 * Map a workspace library package (or one subpath file) to its TypeScript sources.
 * Use ONLY for undeclared test-only siblings (where adding a package.json edge would
 * create a pnpm cycle) or to keep a shared runtime identity (such as HttpError) on one
 * module graph when an aliased sibling pulls it from source under `injectWorkspacePackages`.
 */
export function libraryAlias(domain: string, subpath?: string): Alias {
  const pkg = `@prismshadow/penguin-library-${domain}`;
  if (subpath === undefined) {
    return { find: pkg, replacement: fromRoot(`library/${domain}/src`) };
  }
  return {
    find: `${pkg}/${subpath}`,
    replacement: fromRoot(`library/${domain}/src/${subpath}.ts`),
  };
}

/** Map a workspace package (or subpath) relative to the repo root to its TypeScript sources. */
export function workspaceAlias(find: string | RegExp, relFromRoot: string): Alias {
  return { find, replacement: fromRoot(relFromRoot) };
}

export interface LibraryVitestOptions {
  aliases?: Alias[];
  setupFiles?: string[];
  /**
   * Exclude `src/web/**` (the web half runs in `packages/web/vitest.config.ts`).
   * Set to `false` only for pure-Node libraries without a web half (`db`, `http`, `platform`).
   */
  excludeWeb?: boolean;
}

/**
 * Shared Vitest config for `library/*` Node suites:
 * - Uniform Windows CI deadlines and single test retry (I/O variance on Windows runners);
 *   POSIX keeps fast 5s/10s defaults and 0 retries.
 * - Excludes `src/web/**` by default so web tests run under `packages/web/vitest.config.ts`.
 */
export function libraryVitestConfig(opts: LibraryVitestOptions = {}) {
  return defineConfig({
    ...(opts.aliases && opts.aliases.length > 0 ? { resolve: { alias: opts.aliases } } : {}),
    test: {
      environment: "node",
      testTimeout: process.platform === "win32" ? 60_000 : 5_000,
      hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
      retry: process.platform === "win32" ? 1 : 0,
      ...(opts.setupFiles ? { setupFiles: opts.setupFiles } : {}),
      ...(opts.excludeWeb === false ? {} : { exclude: [...configDefaults.exclude, "src/web/**"] }),
    },
  });
}
