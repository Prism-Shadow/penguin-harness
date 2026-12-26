/**
 * The workbenches domain as a library package: the vocabulary the server's workbenches
 * mechanism implements and the Web App reads, plus the reads and writes behind a workbench's
 * source folder — its Git repository, its compile, its migrations and its App Center. One
 * package, no server dependencies.
 *
 * Subpaths:
 * - `.` - the vocabulary.
 * - `./workbench` - the vocabulary module on its own.
 * - one subpath per module: `./api-types`, `./app-center`, `./app-center-layout`, `./archive`,
 *   `./compile`, `./compile-ui`, `./data-dirs`, `./engines`, `./errors`, `./harness-types`,
 *   `./legacy-evaluation-skills`, `./leftovers`, `./mechanism`, `./manifest`, `./migrate`,
 *   `./migrate-state`, `./page-html`, `./page-sdk`, `./ports`, `./repo`, `./result`, `./routes`,
 *   `./rsi-workbench-migration`, `./service`, `./store`, `./subscribe`, `./ui-runtime`.
 */
export * from "./workbench.js";
export { WorkbenchHost, WorkbenchMain, Workbenches } from "./mechanism.js";
export {
  Workbench,
  type WorkbenchDescription,
  type WorkbenchHostContext,
  type WorkbenchOpenOptions,
  type WorkbenchPage,
} from "./page.js";
export { default } from "./plugin.js";
