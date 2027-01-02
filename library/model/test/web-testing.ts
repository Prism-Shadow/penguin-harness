import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { ModelsModule } from "../src/web/models/module.js";
import { MainSidebarBadgesModule } from "../src/web/models/main-sidebar-badges.module.js";

/** Lift-chain test module for `library/model` (Web domain). */
@Module()
export class ModelWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/model",
    modules: [ModelsModule, MainSidebarBadgesModule],
  };
}
