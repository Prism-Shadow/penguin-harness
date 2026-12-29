/**
 * Signing in to MCP servers as a library package: the contract a running Session and the sign-in
 * routes go by, the credentials behind it, the flow that obtains them, and the routes.
 *
 * Subpaths:
 * - `.` - the contract, the reading of an Agent's entries, and the tables.
 * - `./types` - the wire shapes.
 * - `./credentials-service`, `./sign-in-service` - what implements the contract.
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
export { GuardedFetch } from "./guarded-fetch.js";
export type { ConnectLookup, GuardedFetchOptions, OpenDispatcher } from "./guarded-fetch.js";
export { MCP_SCHEMA, McpSchema } from "./schema.js";
export { mcpServerAuth } from "./session-auth.js";
export type * from "./types.js";
