import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { AgentIndex, Members, Projects } from "./project.js";
import { AgentsRepo } from "./repos/agents.js";
import { MembersRepo } from "./repos/members.js";
import { ProjectsRepo } from "./repos/projects.js";
import { ProjectsSchema } from "./schema.js";

/** Projects, project membership, and agent index repositories. */
@Module({
  children: [ProjectsRepo, MembersRepo, AgentsRepo],
  exports: [Projects, Members, AgentIndex],
})
export class ProjectsStoreModule {}

export default { modules: [ProjectsSchema, ProjectsStoreModule] } satisfies Plugin;
