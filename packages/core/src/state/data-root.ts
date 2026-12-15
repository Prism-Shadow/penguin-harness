/**
 * `@prismshadow/penguin-core/data-root`: core's helpers for code that works on a data root as a
 * whole — beside a running server or with none — without loading the SDK's root entry. Node-only,
 * with no side effect on import.
 *
 * Everything here is an existing core helper, re-exported unchanged:
 *
 * - the layout's path helpers (paths.ts) and the Project listing;
 * - the files of a Project that record absolute paths, and the Workspaces they name
 *   (layout-migration/rewrite.ts), with the same-computer move rule and its text and file rewrites;
 * - moving a folder, the link and stat helpers, and whether a live server holds the data root
 *   (layout-migration/move.ts, link.ts, server-lock.ts);
 * - re-keying Workspace Memory after its Workspace moved (layout-migration/rekey-memory.ts);
 * - the relocation record and its readers (relocation/), with the cross-system path rules.
 *
 * The layout migration's helpers move out of its folder when the migration is removed at 1.0;
 * this subpath keeps exporting them.
 */
export * from "./paths.js";
export { listProjectDirs, type ProjectDirEntry } from "./project-dirs.js";
export {
  movedPath,
  projectPathFiles,
  recordedWorkspaces,
  rewriteFilePaths,
  rewriteTextPaths,
} from "./layout-migration/rewrite.js";
export type { PathMove } from "./layout-migration/journal.js";
export { heldOpen, isRealDir, lstatOrNull, moveDir } from "./layout-migration/move.js";
export { linkDir } from "./layout-migration/link.js";
export { serverHoldingRoot } from "./layout-migration/server-lock.js";
export { rekeyWorkspaceMemory } from "./layout-migration/rekey-memory.js";
export {
  RELOCATIONS_FILE,
  appendRelocation,
  isRelocated,
  readRelocations,
  recordedPathNow,
  recordedTextNow,
  type Relocation,
} from "./relocation/record.js";
export {
  TEXT_VALUE_END,
  flavorOf,
  movedPathAcross,
  pathOf,
  rewriteFilePathsAcross,
  rewriteTextPathsAcross,
  segmentsUnder,
  type FlavoredMove,
  type PathFlavor,
} from "./relocation/path-flavor.js";
export { relocatedPath, relocatedText } from "./windows-data-relocation.js";
