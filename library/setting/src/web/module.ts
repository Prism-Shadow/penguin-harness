/**
 * Settings: the shortcut runtime, which reconciles the shortcut mirror with the account's prefs;
 * Settings itself, a page of the app at `/settings/*` (settings-route.tsx) whose sidebar takes the
 * app's while it is open (settings-sidebar.tsx, through lib/route-sidebar.tsx); its runtime, which
 * answers `requestSettings` and ⌘, (settings-runtime.tsx); and the `sections` slot, through which
 * other modules add pages of their own (iface.ts).
 */
import { Bind, Module, Provide, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { SettingsSectionCode, SettingsSectionData } from "@prismshadow/penguin-web-plugin";
import { isSettingsPath, registerRouteSidebar } from "@prismshadow/penguin-web/internal";
import { ShortcutRuntime } from "./shortcut-runtime";
import { SettingsRuntime } from "./settings-runtime";
import { SettingsRoutePage } from "./settings-route";
import { SettingsSidebarColumn, SettingsSidebarRail } from "./settings-sidebar";
import { setContributedSections } from "./contributed-sections";
import { registerSettingsPaletteSource } from "./settings-palette";
import type { SettingsPages } from "./iface";

@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "settings.page",
        key: "settings",
        path: "/settings/*",
        frame: "shell",
        nav: "none",
        admin: false,
        released: true,
        order: 95,
        title: "Settings",
        titleZh: "设置",
      },
    ],
    "WebAppModule.layers": [
      { id: "settings.shortcuts", order: 20 },
      { id: "settings.runtime", order: 25 },
    ],
  },
})
export class SettingsModule {
  @Provide() pages!: SettingsPages;
  @Bind("settings.page") page = SettingsRoutePage;
  @Bind("settings.shortcuts") shortcuts = ShortcutRuntime;
  @Bind("settings.runtime") runtime = SettingsRuntime;
  setup({ contributions }: ClassCtx) {
    setContributedSections(
      (contributions.sections ?? []).map((c) => ({
        data: c.data as unknown as SettingsSectionData,
        code: c.code as SettingsSectionCode,
        from: c.from,
      })),
    );
    registerRouteSidebar({
      match: isSettingsPath,
      Column: SettingsSidebarColumn,
      Rail: SettingsSidebarRail,
    });
    // The rows the Settings search finds are found from the search palette too.
    registerSettingsPaletteSource();
    this.pages = {};
  }
}
