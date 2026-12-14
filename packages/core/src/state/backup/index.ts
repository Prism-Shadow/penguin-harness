/**
 * The backup file of a whole data root (PRFC-0049): its format, its encrypted secrets and its
 * reader. Core's `./backup` subpath: the restore (data-root-restore/) reads it, and the backup
 * plugin (`@penguinharness/backup`) writes it.
 *
 * It also carries the data root's layout helpers, the readers of the paths a Project's files
 * record, and `movedPath` (which web.db's recorded paths are moved by), which the writer walks by: the plugin's server module bundles what it imports, and
 * through this subpath it takes these few modules rather than the whole of core.
 */
export * from "./format.js";
export * from "./secrets.js";
export * from "./read.js";
export {
  agentAppDir,
  agentDir,
  agentStateDir,
  agentsDir,
  projectConfigPath,
  projectDir,
  projectsDir,
  scratchpadDir,
  sharedEnvDir,
  snapshotsDir,
  tracesDir,
  workspacesDir,
} from "../paths.js";
export { projectPathFiles, recordedWorkspaces } from "../root-paths/path-files.js";
export { movedPath } from "../layout-migration/rewrite.js";
export type { PathMove } from "../layout-migration/journal.js";
