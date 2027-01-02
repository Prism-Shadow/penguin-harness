import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { IndexSources, PluginIndexSettings, StoredIndexSources } from "./index-config.js";
import { PluginModulePreinstallsRepo } from "./repos/plugin-module-preinstalls.js";
import { PluginModuleRequestsRepo } from "./repos/plugin-module-requests.js";
import { PluginSchema } from "./schema.js";

/**
 * The plugin index's sources as a settings group, and the reader the listing and the install
 * face ask per request: above the config store (it reads the document) and beside the routes
 * that consume it.
 */
@Module({
  children: [PluginIndexSettings, StoredIndexSources],
  exports: [IndexSources],
})
export class PluginIndexModule {}

export default {
  modules: [PluginSchema, PluginIndexModule, PluginModuleRequestsRepo, PluginModulePreinstallsRepo],
} satisfies Plugin;
