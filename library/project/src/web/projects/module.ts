/**
 * Projects: the Project switcher, in the sidebar's switcher row in development mode, with the
 * create and settings dialogs it opens — both also mounted as layers a page opens by URL.
 */
import { createElement, type ComponentType } from "react";
import { Bind, Interface, Module, Provide, type ClassCtx, type Slot } from "@prismshadow/penguin-core/kernel";
import type { SidebarSection } from "@prismshadow/penguin-web/internal";
import { ProjectCreateLayer } from "./project-create-layer";
import { ProjectSettingsLayer } from "./project-settings-layer";
import { ProjectSwitcher } from "./project-switcher";

export interface ProjectSettingsSection {
  label(): string;
  icon: string;
  Section: ComponentType<{ projectId: string; isOwner: boolean; scope: string }>;
}

@Interface()
export abstract class ProjectSettings {}

export interface ProjectSettingsSlots {
  /** The key is the Project settings URL segment. Only installed pages are addressable. */
  sections: Slot<{ key: string }, ProjectSettingsSection>;
}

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
  @Provide() pages!: ProjectSettings;
  @Bind("projects.settings") settings!: ComponentType;
  setup({ contributions }: ClassCtx) {
    const sections = (contributions.sections ?? []).map(({ data, code }) => ({
      key: (data as { key: string }).key,
      ...(code as ProjectSettingsSection),
    }));
    this.settings = () => createElement(ProjectSettingsLayer, { sections });
    this.pages = {};
  }
  @Bind("projects.create") create = ProjectCreateLayer;
  @Bind("projects.switcher") switcher: SidebarSection = { Full: ProjectSwitcher };
}
