/**
 * Workbench data-dir path helpers live in `@prismshadow/penguin-library-http/data-dirs` so
 * both `library/setting` and `library/workbench` share one implementation without a circular
 * dependency; re-exported here to preserve `@prismshadow/penguin-library-workbench/data-dirs`.
 */
export {
  agentWritableRoots,
  ensureDir,
  levelFolders,
  MAX_SOCKET_PATH_BYTES,
  realDirs,
  removeBelow,
  socketPathIn,
  WorkbenchDirError,
  type WorkbenchDataLevel,
  type WorkbenchDataPaths,
  type WorkbenchPlace,
} from "@prismshadow/penguin-library-http/data-dirs";
