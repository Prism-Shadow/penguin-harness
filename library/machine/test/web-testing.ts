import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { MachinesModule } from "../src/web/module";

/**
 * Layer-1 test module for `@prismshadow/penguin-library-machine` (web side).
 * Kept separate from `./testing.js` so Node-only tests never import React/DOM modules.
 */
@Module()
export class MachineWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/machine",
    modules: [MachinesModule],
  };
}
