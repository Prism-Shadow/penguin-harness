/**
 * The memory routes moved to the agent domain package
 * (@prismshadow/penguin-library-agent/routes/memory); this file re-exports the moved factory
 * and its deps shape so the server's own import paths keep working.
 */
export { memoryRoutes } from "@prismshadow/penguin-library-agent/routes/memory";
export type { MemoryRouteDeps } from "@prismshadow/penguin-library-agent/routes/memory";
