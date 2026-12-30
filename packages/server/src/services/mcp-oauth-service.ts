/**
 * Signing in to MCP servers, assembled: the services are the MCP package's
 * (@prismshadow/penguin-library-mcp); this file binds them to the database and to the Agents'
 * saved configs and vaults.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import { loadAgentVault } from "@prismshadow/penguin-core";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import { McpCredentials, McpSignIn } from "@prismshadow/penguin-library-mcp/mcp";
import { readMcpEntries } from "@prismshadow/penguin-library-mcp/entry";
import { McpCredentialsService } from "@prismshadow/penguin-library-mcp/credentials-service";
import { McpCredentialsRepo } from "@prismshadow/penguin-library-mcp/repos/mcp-credentials";
import { McpSignInService } from "@prismshadow/penguin-library-mcp/sign-in-service";
import type { Clock, Config, Db, Paths } from "../hmr/capabilities.js";

/** The credentials a Session's MCP requests use, and the flows that obtain them. */
@Module()
export class McpOAuthProvider {
  @Use() private readonly db!: Db;
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly clock!: Clock;
  @Provide() credentials!: McpCredentials;
  @Provide() signIn!: McpSignIn;

  setup() {
    const { clock } = this;
    const repo = new McpCredentialsRepo(this.db);
    const entries = async (projectId: string, agentId: string) => {
      const { config } = await this.agentConfig.getConfig(projectId, agentId);
      const vault = await loadAgentVault(this.paths.root, projectId, agentId);
      return readMcpEntries(config.mcpServers, vault);
    };
    const credentials = new McpCredentialsService({ repo, entries, clock });
    this.credentials = credentials;
    const localOrigin = () => `http://127.0.0.1:${this.config.port}`;
    this.signIn = new McpSignInService({ repo, entries, clock, credentials, localOrigin });
  }
}
