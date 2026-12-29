/**
 * Signing in to MCP servers as a library package: the contract a running Session and the sign-in
 * routes go by, the credentials behind it, the flow that obtains them, and the routes.
 *
 * Subpaths:
 * - `.` - the contract, the reading of an Agent's entries, the tables, and the plugin that brings
 *   them. All of it is copied into the staged plugin, so nothing here imports undici or the SDK.
 * - `./mcp`, `./entry` - the contract and that reading, without the tables.
 * - `./types` - the wire shapes.
 * - `./credentials-service`, `./sign-in-service` - what implements the contract.
 * - `./guarded-fetch` - the connection their requests go through.
 * - `./session-auth` - the answers of a host to a Session's MCP requests.
 * - `./repos/mcp-credentials` - the store.
 * - `./routes` - the HTTP surface.
 */
export { McpCredentials, McpSignIn } from "./mcp.js";
export type {
  McpAuthorizationAnswer,
  McpChallenge,
  McpClientDocument,
  McpFlowRef,
  McpServerRef,
  McpSignInFlow,
  McpSignInStarted,
  McpSignInSubject,
} from "./mcp.js";
export { canonicalUrl, readMcpEntries, readMcpEntry } from "./entry.js";
export type { McpEntry } from "./entry.js";
export { MCP_SCHEMA, McpSchema } from "./schema.js";
export type * from "./types.js";
export { default } from "./plugin.js";
