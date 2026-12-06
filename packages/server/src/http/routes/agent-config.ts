/**
 * The agent config routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/agent-config); this file re-exports the moved
 * factory and its deps shape so the server's own import paths keep working.
 */
export { agentConfigRoutes } from "@prismshadow/penguin-library-agent/routes/agent-config";
export type { AgentConfigRouteDeps } from "@prismshadow/penguin-library-agent/routes/agent-config";
