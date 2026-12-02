/** Removes workbench runtime files left behind after a Project scope folder is deleted. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { projectRunDir } from "@prismshadow/penguin-core";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { ServerDataRoot } from "@prismshadow/penguin-library-scope/server-identity";
import type { AgentPaths } from "./ports.js";
import { removeBelow } from "./workbench-dirs.js";

@Component({
  name: "AgentRunDirsScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "agent.run-dirs", label: "workbench run dirs" }],
  },
})
export class AgentRunDirsScopeParticipant {
  @Use() private readonly paths!: AgentPaths;
  @Use() private readonly dataRoot!: ServerDataRoot;
  @Bind("agent.run-dirs") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleted: async (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId === undefined) return;
        await removeBelow(this.paths.root, projectRunDir(this.dataRoot.root, projectId)).catch(
          () => undefined,
        );
      },
    };
  }
}
