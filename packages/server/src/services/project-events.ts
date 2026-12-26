/**
 * The Project events notifier lives in the projects domain package
 * (@prismshadow/penguin-library-project/events). This file binds it into the platform tree
 * and re-exports the shapes for the server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Members, ProjectEvents, Projects } from "@prismshadow/penguin-library-project";
import { ProjectNotifier } from "@prismshadow/penguin-library-project/events";

export * from "@prismshadow/penguin-library-project/events";

@Module({ name: "ProjectNotifier" })
export class ProjectNotifierProvider {
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Provide() ProjectEvents!: ProjectEvents;
  @Provide() ProjectNotifier!: ProjectNotifier;

  setup() {
    this.ProjectNotifier = Object.assign(new ProjectNotifier(), {
      projects: this.projects,
      members: this.members,
    });
    this.ProjectEvents = this.ProjectNotifier;
  }
}
