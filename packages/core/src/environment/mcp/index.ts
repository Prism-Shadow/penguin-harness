/**
 * MCP module barrel — config resolution and the tool provider bridging MCP Servers into
 * Environment.
 */
export { SIGN_IN_REQUIRED } from "./auth.js";
export type { McpAuthResolver, McpServerAuth } from "./auth.js";
export {
  DEFAULT_MCP_CONNECT_TIMEOUT_MS,
  DEFAULT_MCP_PERMISSION,
  MCP_SERVER_NAME_PATTERN,
  PLUGIN_ROOT_REF,
  VAULT_REF_PATTERN,
  collectVaultRefs,
  mapConfigStrings,
  mcpSkipMessage,
  needsSignIn,
  readsVaultReferences,
  resolveMCPServer,
  resolveMCPServers,
  sendsAuthorization,
  substituteVaultRefs,
} from "./config.js";
export type {
  MCPServerPermissionMode,
  MCPServerSkip,
  ResolvedMCPServer,
  ResolvedMCPTransport,
  ResolveMCPServersResult,
  SkippedMCPServer,
} from "./config.js";
export { McpToolProvider } from "./provider.js";
export type { McpToolProviderOptions } from "./provider.js";
export { renderCallToolResult } from "./result.js";
export { MCP_TOOL_PREFIX, mcpToolName } from "./tool.js";
