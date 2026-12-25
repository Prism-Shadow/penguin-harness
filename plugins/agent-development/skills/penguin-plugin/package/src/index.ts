import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

// Read without being run: write every value out in full, no constants and no spreads.
@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      {
        id: "my-app.card",
        title: "My app",
        titleZh: "我的应用",
        shortDescription: "My app",
        shortDescriptionZh: "我的应用",
        category: "utilities",
        icon: "icon.svg",
      },
    ],
    "PluginLibraryModule.workbenches": [
      { id: "my-app.workbench", name: "my-app", path: "workbenches/my-app" },
    ],
  },
})
export class AppPlugin {}

export default { modules: [AppPlugin] } satisfies Plugin;
