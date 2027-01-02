import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { McpSchema } from "./schema.js";

/** The sign-in tables. The services are the server's: they need its proxy settings and live flows. */
export default { modules: [McpSchema] } satisfies Plugin;
