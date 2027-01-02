/**
 * Web test module for `library/workspace`.
 *
 * Kept separate from `test/testing.ts` so Node suites never pull in React/DOM modules via
 * `src/web/module.ts`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { WorkspaceModule } from "../src/web/module.js";

@Module()
export class WorkspaceWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/workspace",
    modules: [WorkspaceModule],
  };
}
