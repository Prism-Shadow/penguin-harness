/**
 * The platform's public face. The Active Session runtime (SessionManager, the Sessions
 * module tree and their loader/title ports) is the whole package in this slice of the
 * server split; the scheduler, the sessions routes, AMSP and the hot platform land beside
 * it in `src/` as their own slices merge.
 */
export * from "./session-manager.js";
export { McpCatalogs, McpCatalogsProvider } from "./mcp-catalogs.js";
export { default } from "./plugin.js";
