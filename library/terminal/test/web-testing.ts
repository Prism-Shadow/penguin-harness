/**
 * Web test module for `library/terminal`.
 *
 * Kept separate from `test/testing.ts` so Node tests never import React/DOM/web modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { TerminalModule } from "../src/web/module.js";

@Module()
export class TerminalWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/terminal",
    modules: [TerminalModule],
  };
}
