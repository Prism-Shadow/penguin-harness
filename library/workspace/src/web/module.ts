import { mainPanelDefinition as mainPanelworkspace } from "./main-dock-panel";
/**
 * The Workspace files: the dock's Files panel (workspace-panel.tsx), and its Changes panel, what
 * the Session's Tasks edited (changes-panel.tsx).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { changesPanelDefinition } from "./changes-panel";
import { WorkspacePanel } from "./workspace-panel";

@Module({
  contributes: {
    "DockModule.panels": [
      {
        id: "workspace.panel",
        kind: "workspace",
        title: "Files",
        titleZh: "文件浏览",
        icon: "folder",
        order: 20,
      },
      {
        id: "workspace.changes",
        kind: "changes",
        title: "Changes",
        titleZh: "改动",
        icon: "pencil",
        order: 21,
      },
    ],
  },
})
export class WorkspaceModule {
  @Bind("workspace.changes") changes = { mainDefinitions: [changesPanelDefinition] };
  @Bind("workspace.panel") panel = { mainDefinitions: [mainPanelworkspace] };
}
