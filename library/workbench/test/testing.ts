/**
 * Shared test module for `library/workbench` (Node half).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentTestModule } from "../../agent/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { LogTestModule } from "../../log/test/testing.js";
import { ScopeTestModule } from "../../scope/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { AgentStateHistoryModule } from "../src/engines.js";
import { WorkbenchService } from "../src/service.js";

@Module()
export class WorkbenchTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/workbench",
    modules: [AgentStateHistoryModule, WorkbenchService],
    deps: [
      AgentTestModule,
      HttpTestModule,
      LogTestModule,
      ScopeTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
      TraceTestModule,
    ],
  };
}
