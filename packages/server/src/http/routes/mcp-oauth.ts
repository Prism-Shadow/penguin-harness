/** The MCP sign-in routes, bound: the factories are the MCP package's (@prismshadow/penguin-library-mcp/routes). */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { McpSignIn } from "@prismshadow/penguin-library-mcp";
import {
  mcpClientDocumentRoutes,
  mcpOAuthCallbackRoutes,
  mcpOAuthRoutes,
} from "@prismshadow/penguin-library-mcp/routes";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Hono } from "hono";
import type { Config } from "../../hmr/capabilities.js";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "mcp-oauth.callback",
        prefix: "/api/mcp-oauth/callback",
        auth: "none",
        order: 7,
      },
      {
        id: "mcp-oauth.client",
        prefix: "/api/mcp-oauth/client.json",
        auth: "none",
        order: 8,
      },
      {
        id: "mcp-oauth.agent",
        prefix: "/api/projects/:projectId/agents/:agentId/mcp-oauth",
        auth: "user",
        order: 175,
      },
    ],
  },
})
export class McpOAuthRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly access!: Access;
  @Use() private readonly signIn!: McpSignIn;
  @Bind("mcp-oauth.callback") callbackRoutes!: Hono<AppEnv>;
  @Bind("mcp-oauth.client") clientRoutes!: Hono<AppEnv>;
  @Bind("mcp-oauth.agent") agentRoutes!: Hono<AppEnv>;

  setup() {
    const deps = { config: this.config, access: this.access, signIn: this.signIn };
    this.callbackRoutes = mcpOAuthCallbackRoutes(deps);
    this.clientRoutes = mcpClientDocumentRoutes(deps);
    this.agentRoutes = mcpOAuthRoutes(deps);
  }
}
