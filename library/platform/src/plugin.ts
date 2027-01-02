import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AmspRoutes } from "./amsp/module.js";
import { Scheduler } from "./scheduler.js";

/** Platform runtime plugin: schedule runner and public AMSP routes. */
export default { modules: [Scheduler, AmspRoutes] } satisfies Plugin;
