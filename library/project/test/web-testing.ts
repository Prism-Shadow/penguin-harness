/**
 * Web test module for `library/project`.
 *
 * Kept separate from `test/testing.ts` so Node tests never import React/DOM/web modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { ProjectsWebModule } from "../src/web/projects/module.js";

@Module()
export class ProjectWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/project",
    modules: [ProjectsWebModule],
  };
}
