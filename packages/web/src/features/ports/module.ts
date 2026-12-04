import { mainPanelDefinition } from "./main-dock-panel";
import { Bind, Module } from "@prismshadow/penguin-core/kernel";

@Module({
  contributes: {
    "DockModule.panels": [
      {
        id: "ports.panel",
        kind: "ports",
        title: "Ports",
        titleZh: "端口",
        icon: "arrowsOpposed",
        order: 80,
      },
    ],
  },
})
export class PortsModule {
  @Bind("ports.panel") panel = { mainDefinitions: [mainPanelDefinition] };
}
