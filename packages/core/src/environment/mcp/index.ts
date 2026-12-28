/**
 * MCP module barrel — config resolution and the tool provider bridging MCP Servers into
 * Environment.
 */
export {
  DEFAULT_MCP_CONNECT_TIMEOUT_MS,
  DEFAULT_MCP_EXPOSURE,
  DEFAULT_MCP_PERMISSION,
  MCP_SERVER_NAME_PATTERN,
  PLUGIN_ROOT_REF,
  VAULT_REF_PATTERN,
  collectVaultRefs,
  isOnDemand,
  mapConfigStrings,
  mcpSkipMessage,
  needsSignIn,
  readsVaultReferences,
  resolveMCPServer,
  resolveMCPServers,
  substituteVaultRefs,
} from "./config.js";
export type {
  MCPServerExposure,
  MCPServerPermissionMode,
  MCPServerSkip,
  ResolvedMCPServer,
  ResolvedMCPTransport,
  ResolveMCPServersResult,
  SkippedMCPServer,
} from "./config.js";
export { SIGN_IN_CHANGED, SIGN_IN_REQUIRED } from "./auth.js";
export type { McpAuthChallenge, McpAuthResolver, McpServerAuth } from "./auth.js";
export { MCP_CATALOG_MAX_AGE_MS } from "./catalog.js";
export type { McpCatalogStore, McpCatalogTool } from "./catalog.js";
export { McpToolProvider } from "./provider.js";
export type { McpToolProviderOptions } from "./provider.js";
export { renderCallToolResult } from "./result.js";
export { McpConnectError, McpServerClient } from "./server.js";
export { MCP_TOOL_PREFIX, mcpToolName, mcpToolPermission, runMcpTool } from "./tool.js";
