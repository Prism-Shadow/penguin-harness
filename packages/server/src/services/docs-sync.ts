/**
 * Re-exports the `$PENGUIN_HOME/docs` hot-update surface from `@prismshadow/penguin-library-docs`.
 *
 * `DocsModule` and its `DocsModule.entries` contribution slot are owned by the
 * `@prismshadow/penguin-library-docs` library plugin (`./plugin`).
 */
export {
  collectActivePlugins,
  createDocsSync,
  DocsSync,
  docsSyncSettled,
  pluginSlugOf,
  resolveContributedPluginDocs,
  resolveDocsBundleDir,
  syncHomeDocs,
} from "@prismshadow/penguin-library-docs";
export type {
  ActivePluginRecord,
  DocsSyncPorts,
  DocsSyncResult,
  DocsSyncSlots,
} from "@prismshadow/penguin-library-docs";
