/**
 * The harness types moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `harness-types`); this path re-exports them
 * unchanged so the server's own import paths keep one site.
 */
export {
  harnessTypesFile,
  HARNESS_DIR,
  installHarnessTypes,
  readHarnessTable,
} from "@prismshadow/penguin-library-workbench/harness-types";
export type {
  WorkbenchModule,
  WorkbenchModuleCtx,
  WorkbenchPackage,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchRootModule,
} from "@prismshadow/penguin-library-workbench/harness-types";
