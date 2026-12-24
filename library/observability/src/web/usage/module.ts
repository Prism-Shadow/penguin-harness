/**
 * The usage page, a system app (an App Center tile, lib/system-apps.ts), and its overview as a part
 * of Settings › Usage & costs, so the two show the same.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { usageSettingsPage } from "./settings-section";
import { UsagePage } from "./usage-page";

@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "usage.page",
        key: "usage",
        path: "/usage",
        frame: "shell",
        nav: "none",
        admin: false,
        released: true,
        order: 60,
        title: "Cost Center",
        titleZh: "成本中心",
        icon: "barChart",
        app: { order: 40 },
      },
    ],
    "SettingsModule.sections": [
      {
        id: "usage.settings",
        key: "usage-overview",
        group: "personal",
        visibility: "everyone",
        icon: "barChart",
        order: 25,
        category: "usage",
      },
    ],
  },
})
export class UsageModule {
  @Bind("usage.page") page = UsagePage;
  @Bind("usage.settings") settingsPage = usageSettingsPage;
}
