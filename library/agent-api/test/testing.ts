import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { AgentApiStoreModule } from "../src/plugin.js";
import { AgentApiSchema } from "../src/schema.js";

@Module()
export class AgentApiTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/agent-api",
    modules: [AgentApiSchema, AgentApiStoreModule],
    deps: [DbTestModule, SessionTestModule],
  };
}
