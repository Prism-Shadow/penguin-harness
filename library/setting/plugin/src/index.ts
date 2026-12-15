/**
 * Settings as a packaged code plugin (`@prismshadow/penguin-plugin-setting`):
 * provides `SettingsModule` (`ServerSettingsRepo` and `UiPrefsRepo`) implementing `Settings` and
 * `UiPrefsStore` over the host's `Db` capability.
 */
import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { Settings, UiPrefsStore } from "../../src/setting.js";
import { ServerSettingsRepo } from "../../src/repos/server-settings.js";
import { UiPrefsRepo } from "../../src/repos/ui-prefs.js";

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

export default { modules: [SettingsModule] } satisfies Plugin;
