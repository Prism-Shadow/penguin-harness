/**
 * The admin plugin-configuration routes moved to the plugin domain package
 * (@prismshadow/penguin-library-plugin/routes/admin-plugin-config); this file re-exports the
 * moved factory and its deps shape so the server's own import paths keep working.
 */
export { adminPluginConfigRoutes } from "@prismshadow/penguin-library-plugin/routes/admin-plugin-config";
export type {
  PluginConfigResponse,
  PluginConfigRouteDeps,
} from "@prismshadow/penguin-library-plugin/routes/admin-plugin-config";
