/**
 * Web test module for `library/plugin`.
 *
 * Kept separate from `test/testing.ts` so Node tests never import React/DOM/web modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { PluginsModule } from "../src/web/module.js";

@Module()
export class PluginWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/plugin",
    modules: [PluginsModule],
  };
}
