/**
 * What core asks of a host that can sign in (`AgentAssembly.mcpAuth`), answered from the
 * credentials. An answer serves the sign-in it was given for: once there is another, or none, it
 * hands out no token and asks for no second try.
 */
import { SIGN_IN_CHANGED, SIGN_IN_REQUIRED } from "@prismshadow/penguin-core";
import type { McpServerAuth } from "@prismshadow/penguin-core";
import type { McpCredentials } from "./mcp.js";

export function mcpServerAuth(
  credentials: McpCredentials,
  { projectId, agentId }: { projectId: string; agentId: string },
  { name, ...address }: { name: string; url: string; issuer?: string },
): McpServerAuth {
  const ref = { projectId, agentId, server: name, ...address };
  const identity = credentials.identity(ref);
  const stillThis = () => {
    if (credentials.identity(ref) === identity) return;
    const reason = "the sign-in to this server changed";
    throw Object.assign(new Error(reason), { code: SIGN_IN_CHANGED });
  };
  return {
    identity,
    token: async () => {
      stillThis();
      const token = await credentials.token(ref);
      stillThis();
      return token;
    },
    onUnauthorized: async ({ scope, resourceMetadataUrl }, token) => {
      stillThis();
      const again = await credentials.refused(ref, {
        ...(token !== undefined ? { token } : {}),
        ...(scope !== undefined ? { scope } : {}),
        ...(resourceMetadataUrl !== undefined ? { resourceMetadataUrl } : {}),
      });
      stillThis();
      if (again) return;
      const reason = "the Project owner has to sign in to this server in the Agent's settings";
      throw Object.assign(new Error(reason), { code: SIGN_IN_REQUIRED });
    },
    onInsufficientScope: ({ scope }) => {
      if (credentials.identity(ref) !== identity) return;
      credentials.scopeRefused(ref, scope !== undefined ? { scope } : {});
    },
    secrets: () => credentials.secrets(ref),
  };
}
