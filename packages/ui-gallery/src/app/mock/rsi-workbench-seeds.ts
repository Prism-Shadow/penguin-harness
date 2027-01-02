/**
 * Where the pinned Self-Evolution Workbench's seeds are, for the Vite and Vitest configs: an
 * `import.meta.glob` takes an alias but no package name, so benchmark-seeds.ts globs the seed
 * folders through {@link RSI_WORKBENCH_SEEDS}, which the configs point at the folder the package's
 * `./seeds/*` export resolves to. Node code: the configs import it, the page never does.
 */
import { createRequire } from "node:module";
import { dirname } from "node:path";

/** The alias benchmark-seeds.ts globs the seed folders through. */
export const RSI_WORKBENCH_SEEDS = "@rsi-workbench-seeds";

/**
 * The package's `seeds/` folder on this machine: the seeds one file at a time, which the package
 * keeps for this gallery and the landing page (the workbench itself carries them as one archive).
 */
export function rsiWorkbenchSeedsDir(): string {
  const catalog = createRequire(import.meta.url).resolve(
    "@penguinharness/rsi-workbench/seeds/catalog.json",
  );
  return dirname(catalog);
}
