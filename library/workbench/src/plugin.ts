import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AgentStateHistoryModule } from "./engines.js";

/** Agent State history engine host module (`AgentStateHistoryModule.engines` slot). */
export default { modules: [AgentStateHistoryModule] } satisfies Plugin;
