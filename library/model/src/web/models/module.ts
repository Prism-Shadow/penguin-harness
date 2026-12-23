/**
 * The models page, a system app (an App Center tile, lib/system-apps.ts), the pinned group's
 * balance on the sidebar's account row, and what is mounted beside every page: the Project's
 * Default model settings dialog with the first-run guide before it, and the place a model's key is
 * changed over the page that asked.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { NavBadge } from "@prismshadow/penguin-web/internal";
import { ModelsPage } from "./models-page";
import { PinnedBalanceBadge } from "./group-balance";
import { DefaultModelsLayer } from "./default-models-layer";
import { ModelKeyLayer } from "./model-key-layer";

@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "models.page",
        key: "models",
        path: "/models",
        frame: "shell",
        nav: "none",
        admin: false,
        released: true,
        order: 30,
        title: "Models",
        titleZh: "模型库",
        icon: "cube",
        app: { order: 10 },
      },
    ],
    "SidebarModule.navBadges": [{ id: "models.balance", anchor: "account", order: 20 }],
    "WebAppModule.layers": [
      { id: "models.defaults", order: 27 },
      { id: "models.key", order: 29 },
    ],
  },
})
export class ModelsModule {
  @Bind("models.page") page = ModelsPage;
  @Bind("models.balance") balance: NavBadge = { Mark: PinnedBalanceBadge };
  @Bind("models.defaults") defaults = DefaultModelsLayer;
  @Bind("models.key") key = ModelKeyLayer;
}
