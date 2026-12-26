import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AgentStateHistoryModule } from "./engines.js";
import { WorkbenchModule } from "./page.js";

/** Workbench directory runtime (`WorkbenchModule`) and Agent State history engine host (`AgentStateHistoryModule`). */
export default { modules: [AgentStateHistoryModule, WorkbenchModule] } satisfies Plugin;
