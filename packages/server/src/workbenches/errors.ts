/**
 * The workbench error vocabulary moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `errors`); this path re-exports it unchanged so
 * the server's own import paths keep one site.
 */
export { WorkbenchNotFound } from "@prismshadow/penguin-library-workbench/errors";
