import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { DbModule } from "./module.js";

/** Host SQLite database module providing `Db` and hosting the `DbModule.schemas` slot. */
export default { modules: [DbModule] } satisfies Plugin;
