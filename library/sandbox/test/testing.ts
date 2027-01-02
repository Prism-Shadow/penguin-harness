import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { PluginTestModule } from "../../plugin/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SandboxModule } from "../src/module.js";
import { SandboxSettingsModule } from "../src/plugin.js";

@Module()
export class SandboxTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/sandbox",
    modules: [SandboxModule, SandboxSettingsModule],
    deps: [SessionTestModule, SettingTestModule, PluginTestModule],
  };
}
