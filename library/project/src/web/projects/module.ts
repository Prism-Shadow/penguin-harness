/**
 * Projects: the Project switcher, in the sidebar's switcher row in development mode, with the
 * create and settings dialogs it opens.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { SidebarSection } from "@prismshadow/penguin-web/internal";
import { ProjectSettingsLayer } from "./project-settings-layer";
import { ProjectSwitcher } from "./project-switcher";

@Module({
  contributes: {
    "WebAppModule.layers": [{ id: "projects.settings", order: 26 }],
    "SidebarModule.sections": [
      { id: "projects.switcher", mode: "dev", place: "header", order: 10 },
    ],
  },
})
export class ProjectsWebModule {
  @Bind("projects.settings") settings = ProjectSettingsLayer;
  @Bind("projects.switcher") switcher: SidebarSection = { Full: ProjectSwitcher };
}
