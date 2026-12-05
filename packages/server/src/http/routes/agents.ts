/**
 * The agents routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/agents); this file re-exports the moved
 * factories and their deps shape so the server's own import paths keep working.
 */
export {
  agentsRoutes,
  agentDeletionsRoutes,
} from "@prismshadow/penguin-library-agent/routes/agents";
export type { AgentsRouteDeps } from "@prismshadow/penguin-library-agent/routes/agents";
