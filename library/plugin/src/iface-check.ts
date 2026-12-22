/**
 * The interface checker moved to the http domain package
 * (`@prismshadow/penguin-library-http/iface-check`, workbenches restack S19) — it reads the
 * TypeScript loader and core only, and the workbench domain library needs it without
 * reaching into this package. Re-exported here unchanged so the package's own import sites
 * and the `./iface-check` export keep one place.
 */
export {
  checkIfaces,
  ifaceQuestions,
  packageOf,
  renderDts,
  sameDeclarations,
  IfaceRenderError,
} from "@prismshadow/penguin-library-http/iface-check";
export type {
  IfaceCheckResult,
  IfaceQuestion,
} from "@prismshadow/penguin-library-http/iface-check";
