/**
 * The modules behind system apps, listed again at every boot: moved to the setting domain
 * library (@prismshadow/penguin-library-setting/system-app-relist, services+routes restack
 * S14). This file re-exports the moved shapes for the server's own import paths; the binding
 * (hmr/platform.ts) is unchanged — the deps shape moved as it was.
 */
export {
  relistSystemAppModules,
  type SystemAppRelistDeps,
} from "@prismshadow/penguin-library-setting/system-app-relist";
