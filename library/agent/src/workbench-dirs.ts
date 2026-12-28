/**
 * Link-safety helpers live in `@prismshadow/penguin-library-http/data-dirs` so `library/agent`,
 * `library/setting`, and `library/workbench` share one implementation without cycles; re-exported
 * here to preserve existing `@prismshadow/penguin-library-agent/workbench-dirs` imports.
 */
export {
  realDirs,
  removeBelow,
  WorkbenchDirError,
} from "@prismshadow/penguin-library-http/data-dirs";
