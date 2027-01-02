/**
 * The TypeScript loader moved to the http domain package
 * (`@prismshadow/penguin-library-http/typescript`, workbenches restack S19) — it reads only
 * node and the platform ports, and the workbench domain library needs it without reaching
 * into this package. Re-exported here unchanged so the package's own import sites and the
 * `./typescript` export keep one place.
 */
export {
  compilerFile,
  DEFAULT_LIBRARIES,
  loadTypeScript,
  nodeTypesFrom,
  nodeTypesRoot,
  TypeScriptUnavailable,
} from "@prismshadow/penguin-library-http/typescript";
export type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
