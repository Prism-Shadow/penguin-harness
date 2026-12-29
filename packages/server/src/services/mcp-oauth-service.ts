/**
 * Signing in to MCP servers, assembled: the services are the MCP package's
 * (@prismshadow/penguin-library-mcp); this file binds them to the database, the Agents' saved
 * configs and vaults, and a connection that goes by the administrator's proxy settings.
 */
import { Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import { loadAgentVault, watchMcpServers } from "@prismshadow/penguin-core";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import { McpCredentials, McpSignIn } from "@prismshadow/penguin-library-mcp/mcp";
import { readMcpEntries } from "@prismshadow/penguin-library-mcp/entry";
import { GuardedFetch } from "@prismshadow/penguin-library-mcp/guarded-fetch";
import { McpCredentialsService } from "@prismshadow/penguin-library-mcp/credentials-service";
import { McpCredentialsRepo } from "@prismshadow/penguin-library-mcp/repos/mcp-credentials";
import { McpSignInService } from "@prismshadow/penguin-library-mcp/sign-in-service";
import type { McpCatalogs } from "@prismshadow/penguin-library-platform";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { Agent } from "undici";
import type { Clock, Config, Db, Paths } from "../hmr/capabilities.js";
import { buildProxyDispatcher } from "../net/proxy.js";

/** The credentials a Session's MCP requests use, and the flows that obtain them. */
@Module()
export class McpOAuthProvider {
  @Use() private readonly db!: Db;
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly settings!: Settings;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly clock!: Clock;
  @Use() private readonly catalogs!: McpCatalogs;
  @Provide() credentials!: McpCredentials;
  @Provide() signIn!: McpSignIn;

  setup(ctx: ClassCtx) {
    const { clock } = this;
    const { root } = this.paths;
    const repo = new McpCredentialsRepo(this.db);
    // The settings are read per request: a dispatcher is opened for each one, and the process-wide
    // dispatcher can't be used because the address check has to sit in the connection itself.
    const fetch = new GuardedFetch({
      openDispatcher: (lookup) => {
        const connect = { lookup: lookup as never };
        return buildProxyDispatcher(
          {
            proxyForApp: this.settings.getProxyForApp(),
            proxyUrl: this.settings.getProxyUrl(),
          },
          process.env,
          new Agent({ connect }),
          connect,
        );
      },
    });
    const entries = async (projectId: string, agentId: string) => {
      const { config } = await this.agentConfig.getConfig(projectId, agentId);
      return readMcpEntries(config.mcpServers, await loadAgentVault(root, projectId, agentId));
    };
    const credentials = new McpCredentialsService({
      repo,
      entries,
      catalogs: this.catalogs,
      root,
      fetch,
      clock,
    });
    this.credentials = credentials;
    const signIn = new McpSignInService({
      repo,
      credentials,
      fetch,
      clock,
      localOrigin: () => `http://127.0.0.1:${this.config.port}`,
      entries,
    });
    this.signIn = signIn;
    ctx.effect(
      watchMcpServers(root, {
        adding: (projectId, agentId, names) => signIn.entriesAdding(projectId, agentId, names),
        edited: (projectId, agentId, names) => signIn.entriesEdited(projectId, agentId, names),
      }),
    );
  }
}
