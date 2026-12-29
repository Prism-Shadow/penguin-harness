/**
 * Narrow Node-only plugin host and library discovery entry point (`@prismshadow/penguin-core/plugin-host`).
 *
 * Exposes plugin prefix/library host registration, disk library readers, category grouping,
 * `ifaces.json` table reading, and per-Project `[plugins]` table helpers without pulling the
 * full SDK root barrel (Agent/Session/MMSP/LLM/MCP/Environment).
 *
 * Shares the same underlying modules and process-wide singleton state as `@prismshadow/penguin-core`.
 */
export {
  useInstalledPluginPrefix,
  useLibraryHost,
  usePushedPluginLibrary,
  workspacePluginRoot,
} from "./library-host.js";
export {
  currentLibraryPlugins,
  libraryPlugin,
  libraryPluginPackage,
  libraryPluginReadme,
  librarySkill,
  loadDefaultInstallPlugins,
  loadLibraryPlugins,
  loadPreinstalledPlugins,
  readLibraryPackage,
  readPackageCard,
  usePreinstallExclusions,
} from "./library-reader.js";
export type {
  HookManifest,
  LibraryHooks,
  LibraryPlugin,
  LibrarySkill,
  LibraryWorkbench,
} from "./library-reader.js";
export { PLUGIN_CATEGORIES, groupPlugins, loadPluginGroups } from "./categories.js";
export type { PluginCategory, ResolvedPluginGroup } from "./categories.js";
export { IFACES_FILE, packageEntry, readPluginTable } from "./table.js";
export type { PluginDeclaration, PluginTable } from "./table.js";
export { readPackageJson } from "./package-json.js";
export type { NpmPackage } from "./package-json.js";
export type { IconImage } from "./icon.js";
export {
  PLUGIN_MACHINE_ID,
  effectivePluginTable,
  parsePluginTable,
  parsePluginTables,
  pluginTableToToml,
  pluginTablesToToml,
} from "../state/plugin-tables.js";
export type { PluginRequirement, PluginTables } from "../state/plugin-tables.js";
export { listProjectDirs } from "../state/project-dirs.js";
export type { ProjectDirEntry } from "../state/project-dirs.js";
export { projectConfigPath } from "../state/paths.js";
export { parseProjectConfigToml } from "../state/project-config.js";
