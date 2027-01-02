/**
 * Web test module contributing `AgentsWebModule` without pulling React/DOM into Node `test/testing.ts`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentsWebModule } from "../src/web/agents/module.js";

@Module()
export class AgentWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/agent",
    modules: [AgentsWebModule],
  };
}
