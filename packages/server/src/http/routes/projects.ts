/**
 * Project-admin routes re-exported from `@prismshadow/penguin-library-project/projects-routes`,
 * plus the server's `ProjectAdminRoutes` component that wires the pure builders to the real
 * `Desktop` capability (`desktopMode: this.desktop.current() !== null`).
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { ProjectLifecycle } from "@prismshadow/penguin-library-project";
import { projectsRoutes } from "@prismshadow/penguin-library-project/projects-routes";
import { membersRoutes } from "@prismshadow/penguin-library-project/members-routes";
import type { Desktop } from "../../hmr/capabilities.js";
import type { Machines } from "../../machines/service.js";

export * from "@prismshadow/penguin-library-project/projects-routes";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "project-admin.projects",
        prefix: "/api/projects",
        auth: "user",
        order: 80,
      },
      {
        id: "project-admin.members",
        prefix: "/api/projects/:projectId/members",
        auth: "user",
        order: 90,
      },
    ],
  },
})
export class ProjectAdminRoutes {
  @Use() private readonly projectService!: ProjectLifecycle;
  @Use() private readonly desktop!: Desktop;
  @Use() private readonly machines!: Machines;
  @Bind("project-admin.projects") projectsRoutes!: Hono<AppEnv>;
  @Bind("project-admin.members") membersRoutes!: Hono<AppEnv>;
  setup() {
    this.projectsRoutes = projectsRoutes({
      projectService: this.projectService,
      machines: this.machines,
    });
    this.membersRoutes = membersRoutes({
      projectService: this.projectService,
      desktopMode: this.desktop.current() !== null,
    });
  }
}
