/**
 * Project-admin routes re-exported from `@prismshadow/penguin-library-project/projects-routes`,
 * plus the server's `ProjectAdminRoutes` component that wires the pure builders to the real
 * services.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import type { ProjectLifecycle } from "@prismshadow/penguin-library-project";
import { projectsRoutes } from "@prismshadow/penguin-library-project/projects-routes";
import { membersRoutes } from "@prismshadow/penguin-library-project/members-routes";
import type { Machines } from "@prismshadow/penguin-library-machine/service";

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
  @Use() private readonly machines!: Machines;
  @Bind("project-admin.projects") projectsRoutes!: Hono<AppEnv>;
  @Bind("project-admin.members") membersRoutes!: Hono<AppEnv>;
  setup() {
    this.projectsRoutes = projectsRoutes({
      projectService: this.projectService,
      machines: this.machines,
    });
    this.membersRoutes = membersRoutes({ projectService: this.projectService });
  }
}
