/**
 * Node test module for `library/terminal`.
 *
 * Contributes the real `TerminalModule` with zero React/DOM imports.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AuthTestModule } from "../../auth/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { MachineTestModule } from "../../machine/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TerminalModule } from "../src/plugin.js";

@Module()
export class TerminalTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/terminal",
    modules: [TerminalModule],
    deps: [
      AuthTestModule,
      HttpTestModule,
      MachineTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
    ],
  };
}
