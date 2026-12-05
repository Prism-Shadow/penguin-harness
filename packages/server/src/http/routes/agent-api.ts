/**
 * The agent API routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/agent-api); this file re-exports the moved
 * factory and its deps shape so the server's own import paths keep working.
 */
export { agentApiRoutes } from "@prismshadow/penguin-library-agent/routes/agent-api";
export type {
  AgentApiRouteDeps,
  AgentApiKeyMint,
} from "@prismshadow/penguin-library-agent/routes/agent-api";
