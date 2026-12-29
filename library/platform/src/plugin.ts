import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { Scheduler } from "./scheduler.js";

/** Schedule runner component providing the Scheduling contract. */
export default { modules: [Scheduler] } satisfies Plugin;
