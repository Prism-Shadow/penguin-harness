import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { AuthTestModule } from "../../auth/test/testing.js";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { ModelTestModule } from "../../model/test/testing.js";
import { ProjectTestModule } from "../../project/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { MachineSchema } from "../src/schema.js";
import { TerminalRelay } from "../src/terminal-relay.js";

/**
 * Node test module for `library/machine`.
 *
 * Contributes the real production `@Component` classes (`MachineSchema`, `TerminalRelay`)
 * and links upstream `*TestModule` dependencies for topological lift-chain composition.
 */
@Module()
export class MachineTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/machine",
    modules: [MachineSchema, TerminalRelay],
    deps: [
      AgentApiTestModule,
      AuthTestModule,
      CliTestModule,
      DbTestModule,
      HttpTestModule,
      ModelTestModule,
      ProjectTestModule,
      SessionTestModule,
      SysTestModule,
      TraceTestModule,
      WorkspaceTestModule,
    ],
  };
}
