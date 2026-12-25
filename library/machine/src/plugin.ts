import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { TerminalRelay } from "./terminal-relay.js";

/** Remote machine terminal stream relay (`RemoteTerminals` contract). */
export default { modules: [TerminalRelay] } satisfies Plugin;
