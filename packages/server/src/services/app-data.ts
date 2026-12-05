/**
 * A system app's own folders in a Project (PRFC-0036 `AppData`): moved to the setting domain
 * library (@prismshadow/penguin-library-setting/app-data, services+routes restack S14),
 * @Component included (its capabilities are the host Paths and the Projects mechanism, both
 * domain vocabulary). This file re-exports the moved shapes for the server's own import paths.
 */
export { AppData, SystemAgentAppData } from "@prismshadow/penguin-library-setting/app-data";
export type { AppDataPaths } from "@prismshadow/penguin-library-setting/app-data";
