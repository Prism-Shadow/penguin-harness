/**
 * Node test module for `library/session`.
 *
 * Contributes the real session schema, repositories, runtime state registries, and agent opener
 * module with zero React/DOM imports.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { AgentOpenerModule } from "../src/plugin.js";
import { SchedulesRepo } from "../src/repos/schedules.js";
import { SessionsRepo } from "../src/repos/sessions.js";
import { AgentStateStore } from "../src/runtime/agent-state.js";
import { SessionDriverRegistry } from "../src/runtime/session-drivers.js";
import { SessionSources } from "../src/runtime/session-sources.js";
import { SessionSchema } from "../src/schema.js";

@Module()
export class SessionTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/session",
    modules: [
      SessionSchema,
      SessionsRepo,
      SchedulesRepo,
      AgentStateStore,
      SessionSources,
      SessionDriverRegistry,
      AgentOpenerModule,
    ],
    deps: [DbTestModule, CliTestModule, HttpTestModule, SysTestModule, WorkspaceTestModule],
  };
}
