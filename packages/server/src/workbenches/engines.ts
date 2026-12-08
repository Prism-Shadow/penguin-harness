/**
 * The Agent State engines moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `engines`); this path re-exports them unchanged
 * so the server's own import paths keep one site.
 */
export {
  AgentStateEngines,
  AgentStateHistoryModule,
  EngineChoice,
} from "@prismshadow/penguin-library-workbench/engines";
export type { AgentStateEnginesSlots } from "@prismshadow/penguin-library-workbench/engines";
