/**
 * Whether a package's build writes type declarations: the one place that decides it, spread into
 * every tsup config that has any.
 *
 *   export default defineConfig({ entry: […], …, ...declarations() });
 *
 * PENGUIN_BUILD_JS_ONLY=1 is a build of JavaScript alone: what an app package, a dev server
 * (scripts/dev-prebuild.mjs) or a test run needs, since none of them reads a declaration.
 * Declarations are most of a full build's time, and a package waits for those of every package it
 * depends on. What a build step does read of another package's types it reads from the sources
 * (scripts/lib/workspace-types.mjs), whichever way the packages were built.
 *
 * Typechecking and publishing need the declarations: build without the variable for those.
 * scripts/test/declarations.test.mjs holds every package to this.
 */

/** The declaration files a JavaScript-only build leaves where an earlier full build put them. */
const EARLIER = "**/*.d.ts";

export const JS_ONLY = process.env.PENGUIN_BUILD_JS_ONLY === "1";

/**
 * tsup's `dts` and `clean` for a package that has declarations. `keep` names files under the
 * output directory another build of the package owns. A JavaScript-only build also leaves an
 * earlier build's declarations, so that a dev start does not take away the types an editor and
 * `pnpm typecheck` read; a package that ships its `dist/` as it stands (a plugin) passes
 * `{ ships: true }` and is left with none rather than old ones. `stripInternal` leaves members
 * tagged `@internal` out of the declarations.
 */
export function declarations({ keep = [], ships = false, stripInternal = false } = {}) {
  const kept = JS_ONLY && !ships ? [...keep, EARLIER] : keep;
  const dts = stripInternal ? { compilerOptions: { stripInternal: true } } : true;
  return {
    dts: JS_ONLY ? false : dts,
    clean: kept.length === 0 ? true : kept.map((file) => `!${file}`),
  };
}
