import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { LogTestModule } from "../../log/test/testing.js";
import { PluginTestModule } from "../../plugin/test/testing.js";
import { DocsModule } from "../src/plugin.js";

/**
 * Test enricher for `library/docs`, contributing the real `DocsModule`.
 * Host ports (`DocsPluginLocator`, `DocsPluginHmr`, `DocsPluginLog`) are supplied
 * by downstream/host test modules.
 */
@Module()
export class DocsTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/docs",
    modules: [DocsModule],
    deps: [LogTestModule, PluginTestModule],
  };
}
