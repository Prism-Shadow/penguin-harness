/**
 * Projects: the Project rows of the account menu at the sidebar's foot in development mode, with
 * the create and settings dialogs they open — both mounted as layers opened by URL.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { SidebarSection } from "@prismshadow/penguin-web/internal";
import { ProjectCreateLayer } from "./project-create-layer";
import { ProjectSettingsLayer } from "./project-settings-layer";
import { ProjectMenu } from "./project-menu";

@Module({
  contributes: {
    "WebAppModule.layers": [
      { id: "projects.settings", order: 26 },
      { id: "projects.create", order: 28 },
    ],
    "SidebarModule.sections": [{ id: "projects.switcher", mode: "dev", place: "menu", order: 10 }],
  },
})
export class ProjectsWebModule {
  @Bind("projects.settings") settings = ProjectSettingsLayer;
  @Bind("projects.create") create = ProjectCreateLayer;
  @Bind("projects.switcher") switcher: SidebarSection = { Full: ProjectMenu };
}
