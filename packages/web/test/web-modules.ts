/**
 * The Web App's module manifest: which feature directories are modules, and what each may
 * import from the rest of the app. vitest.config.ts includes each module's internal tests, and
 * web-modules.test.ts enforces these boundaries.
 *
 * A module is either `src/features/<name>/` or, when `externalRoot` is set, a domain package's
 * web half (its `./web` face) that the app compiles in. Either way it has:
 * - `index.ts`, its public entry — the only file outside code may import;
 * - `module.ts`, its kernel module declaration;
 * - `test/`, its unit tests — included by vitest.config.ts;
 * - `dependsOn`, the files outside the directory its own sources and tests may import, as
 *   paths relative to `src/` without extension (for an external module, the hub files it
 *   compiles against, such as `internal`). A path ending in `/` admits the whole directory.
 *   Another module is named by its entry (`features/<name>/index`, `external/<name>/index`).
 */
export interface WebModule {
  name: string;
  dependsOn: readonly string[];
  /** The module's root directory, relative to the repository root, when it lives outside src/. */
  externalRoot?: string;
}

export const WEB_MODULES: readonly WebModule[] = [
  // The terminal's web half lives in library/terminal (its ./web face) since W17: the app
  // compiles it in, the dock reaches it through the face, and its unit tests are included
  // from there. Its sources reach the app only through the internal hub, which dependsOn
  // admits by its src key.
  {
    name: "terminal",
    dependsOn: ["internal"],
    externalRoot: "library/terminal/src/web",
  },
];
