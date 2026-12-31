import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { WorkbenchModule } from "./page.js";

/** Workbench directory runtime (`WorkbenchModule`). */
export default { modules: [WorkbenchModule] } satisfies Plugin;
