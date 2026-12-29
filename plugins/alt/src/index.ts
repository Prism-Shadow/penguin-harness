import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.workbenches": [
      { id: "alt.workbench.alt", name: "alt", path: "workbenches/alt" },
    ],
  },
})
export class AltPlugin {}

export default { modules: [AltPlugin] } satisfies Plugin;
