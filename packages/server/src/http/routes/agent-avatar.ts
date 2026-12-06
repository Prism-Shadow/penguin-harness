/**
 * The agent avatar routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/agent-avatar); this file re-exports the moved
 * factory and its deps shape so the server's own import paths keep working.
 */
export { agentAvatarRoutes } from "@prismshadow/penguin-library-agent/routes/agent-avatar";
export type { AgentAvatarRouteDeps } from "@prismshadow/penguin-library-agent/routes/agent-avatar";
