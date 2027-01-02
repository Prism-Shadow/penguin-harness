import type { Plugin } from "@prismshadow/penguin-core/plugin";
import {
  MachineIdentityModule,
  MachinesModule,
  SessionForwardRoutes,
} from "./runtime-module.js";
import { MachineSchema } from "./schema.js";
import { TerminalRelay } from "./terminal-relay.js";

/** Remote machine schema, terminal stream relay, identity, service, and session forwarding. */
export default {
  modules: [
    MachineSchema,
    TerminalRelay,
    MachineIdentityModule,
    MachinesModule,
    SessionForwardRoutes,
  ],
} satisfies Plugin;
