/**
 * MCP module barrel — config resolution and the tool provider bridging MCP Servers into
 * Environment.
 */
export {
  DEFAULT_MCP_CONNECT_TIMEOUT_MS,
  DEFAULT_MCP_EXPOSURE,
  DEFAULT_MCP_IDLE_TIMEOUT_MS,
  DEFAULT_MCP_PERMISSION,
  MAX_MCP_DESCRIPTION_CHARS,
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
  sanitizeMcpServerDescription,
  substituteVaultRefs,
  withoutMcpPublicMetadata,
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
export {
  MCP_TOOL_PREFIX,
  McpToolProvider,
  mcpToolName,
  projectMcpCallToolResult,
  renderCallToolResult,
  scoreMcpToolCandidate,
} from "./provider.js";
export type {
  McpDiscoveredTool,
  McpResourceEntry,
  McpServerStatusEntry,
  McpToolProviderOptions,
  McpToolSearchMatch,
} from "./provider.js";
