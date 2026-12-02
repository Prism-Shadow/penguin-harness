/** Deletes Agent API keys belonging to a deleting Project scope. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { AgentApi } from "./agent-api.js";

@Component({
  name: "AgentApiScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "agent-api.keys", label: "Agent API keys" }],
  },
})
export class AgentApiScopeParticipant {
  @Use() private readonly agentApi!: AgentApi;
  @Bind("agent-api.keys") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.agentApi.deleteByProject(projectId);
      },
    };
  }
}
