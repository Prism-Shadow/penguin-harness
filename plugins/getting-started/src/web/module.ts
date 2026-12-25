/**
 * The new-user guide in the Web App: the panel in the page's corner (a layer), its page of the
 * Settings dialog, and its word on whether it is taking a new account through its first run.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { GuideLayer } from "./guide-layer";
import { firstRunGuide } from "./guide-state";
import { guideSettingsPage } from "./settings-page";

@Module({
  contributes: {
    "WebAppModule.serverModules": [
      { id: "getting-started.server", module: "GettingStartedModule" },
    ],
    "WebAppModule.layers": [{ id: "getting-started.layer", order: 45 }],
    "WebAppModule.firstRunGuides": [{ id: "getting-started.first-run", order: 10 }],
    "SettingsModule.sections": [
      {
        id: "getting-started.settings",
        key: "getting-started",
        group: "personal",
        visibility: "everyone",
        icon: "checkCircle",
        // After Storage (55), before Account (60).
        order: 57,
      },
    ],
  },
})
export class GettingStartedWebModule {
  @Bind("getting-started.layer") layer = GuideLayer;
  @Bind("getting-started.first-run") firstRun = firstRunGuide;
  @Bind("getting-started.settings") settingsPage = guideSettingsPage;
}
