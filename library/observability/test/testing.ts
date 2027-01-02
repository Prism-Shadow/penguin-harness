import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { ModelTestModule } from "../../model/test/testing.js";
import { ProjectTestModule } from "../../project/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { ObservabilityModule } from "../src/plugin.js";
import { ObservabilitySchema } from "../src/schema.js";

@Module()
export class ObservabilityTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/observability",
    modules: [ObservabilitySchema, ObservabilityModule],
    deps: [
      AgentApiTestModule,
      CliTestModule,
      DbTestModule,
      HttpTestModule,
      ModelTestModule,
      ProjectTestModule,
      SysTestModule,
      TraceTestModule,
    ],
  };
}
