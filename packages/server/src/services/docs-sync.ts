/**
 * Re-exports the `$PENGUIN_HOME/docs` hot-update surface from `@prismshadow/penguin-library-docs`.
 *
 * `DocsModule` and its `DocsModule.entries` contribution slot are owned by the
 * library plugin loaded from the default export of `@prismshadow/penguin-library-docs`.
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
