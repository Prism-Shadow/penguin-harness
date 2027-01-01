import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AuthSchema } from "./schema.js";

export default { modules: [AuthSchema] } satisfies Plugin;
