/** What core asks of a host that can sign in (`AgentAssembly.mcpAuth`), answered from the credentials. */
import { SIGN_IN_REQUIRED } from "@prismshadow/penguin-core";
import type { McpServerAuth } from "@prismshadow/penguin-core";
import type { McpCredentials } from "./mcp.js";

export function mcpServerAuth(
  credentials: McpCredentials,
  { projectId, agentId }: { projectId: string; agentId: string },
  { name, ...address }: { name: string; url: string; issuer?: string },
): McpServerAuth {
  const ref = { projectId, agentId, server: name, ...address };
  const identity = credentials.identity(ref);
  return {
    ...(identity !== undefined ? { identity } : {}),
    token: () => credentials.token(ref),
    onUnauthorized: async ({ scope, resourceMetadataUrl }, token) => {
      const again = await credentials.refused(ref, {
        ...(token !== undefined ? { token } : {}),
        ...(scope !== undefined ? { scope } : {}),
        ...(resourceMetadataUrl !== undefined ? { resourceMetadataUrl } : {}),
      });
      if (again) return;
      const reason = "the Project owner has to sign in to this server in the Agent's settings";
      throw Object.assign(new Error(reason), { code: SIGN_IN_REQUIRED });
    },
    onInsufficientScope: ({ scope }) =>
      credentials.scopeRefused(ref, scope !== undefined ? { scope } : {}),
    secrets: () => credentials.secrets(ref),
  };
}
