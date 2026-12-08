/**
 * The workbenches mechanism moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `mechanism`); this path re-exports it unchanged
 * so the server's own import paths keep one site.
 */
export { WorkbenchHost, WorkbenchMain, Workbenches } from "@prismshadow/penguin-library-workbench";
export type {
  WorkbenchApprovalMode,
  WorkbenchDataLevel,
  WorkbenchDataPaths,
} from "@prismshadow/penguin-library-workbench";
