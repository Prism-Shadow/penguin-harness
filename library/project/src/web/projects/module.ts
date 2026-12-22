/**
 * Projects: the Project switcher at the sidebar's head in development mode, with the create and
 * settings dialogs its menu opens — both mounted as layers opened by URL.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { SidebarSection } from "@prismshadow/penguin-web/internal";
import { ProjectCreateLayer } from "./project-create-layer";
import { ProjectSettingsLayer } from "./project-settings-layer";
import { ProjectSwitcher, ProjectSwitcherRail } from "./project-switcher";

@Module({
  contributes: {
    "WebAppModule.layers": [
      { id: "projects.settings", order: 26 },
      { id: "projects.create", order: 28 },
    ],
    "SidebarModule.sections": [
      { id: "projects.switcher", mode: "dev", place: "header", order: 10 },
    ],
  },
})
export class ProjectsWebModule {
  @Bind("projects.settings") settings = ProjectSettingsLayer;
  @Bind("projects.create") create = ProjectCreateLayer;
  @Bind("projects.switcher") switcher: SidebarSection = {
    Full: ProjectSwitcher,
    Rail: ProjectSwitcherRail,
  };
}
