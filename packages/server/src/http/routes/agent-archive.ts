/**
 * The agent archive (export/import) routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/agent-archive); this file re-exports the moved
 * factory and its deps shape so the server's own import paths keep working.
 */
export { agentArchiveRoutes } from "@prismshadow/penguin-library-agent/routes/agent-archive";
export type { AgentArchiveRouteDeps } from "@prismshadow/penguin-library-agent/routes/agent-archive";
