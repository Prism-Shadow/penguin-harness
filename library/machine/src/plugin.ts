import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { MachineSchema } from "./schema.js";
import { TerminalRelay } from "./terminal-relay.js";

/** Remote machine schema and terminal stream relay (`RemoteTerminals` contract). */
export default { modules: [MachineSchema, TerminalRelay] } satisfies Plugin;
