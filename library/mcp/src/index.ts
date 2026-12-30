/**
 * Signing in to MCP servers: the contract, the tables and the plugin that brings them. The rest has
 * a subpath of its own, because this file is copied whole into the staged plugin: `./credentials-service`
 * and `./sign-in-service` (what implements the contract), `./entry`, `./repos/mcp-credentials` (the
 * store), `./routes` (the HTTP surface) and `./types` (the wire shapes).
 */
export { McpCredentials, McpSignIn } from "./mcp.js";
export { MCP_SCHEMA, McpSchema } from "./schema.js";
export type * from "./types.js";
export { default } from "./plugin.js";
