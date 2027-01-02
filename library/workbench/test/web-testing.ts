/**
 * Shared test module for `library/workbench` (web half).
 * Kept separate from `test/testing.ts` so Node tests never pull React/DOM modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AppCenterModule } from "../src/web/app-center/module.js";
import { WorkbenchesModule } from "../src/web/workbenches/module.js";

@Module()
export class WorkbenchWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/workbench",
    modules: [AppCenterModule, WorkbenchesModule],
    deps: [],
  };
}
