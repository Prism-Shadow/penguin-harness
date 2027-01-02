import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { UsageModule } from "../src/web/usage/module.js";

@Module()
export class ObservabilityWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/observability",
    modules: [UsageModule],
  };
}
