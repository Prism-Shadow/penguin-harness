import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { SettingsModule } from "../src/web/module.js";

/**
 * Web-side test module for `library/setting`: contributes the real web `SettingsModule`
 * under the `"web"` environment without pulling React/DOM imports into Node `test/testing.ts`.
 */
@Module()
export class SettingWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/setting",
    modules: [SettingsModule],
    deps: [],
  };
}
