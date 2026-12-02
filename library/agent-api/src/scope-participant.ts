/**
 * The Agent API domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the
 * Agents' API settings and keys are the domain's own data, and a scope that is going away
 * exposes nothing — every settings row and key of the Project drops with it. The cleanup
 * moves here so the owner drives the cascade through ScopeLifecycle without naming any
 * holder, and this package never imports library/project.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data. Nothing here grants or checks access (PRFC-0026): whoever drove the cascade has
 * already established the right to delete.
 */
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
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.agentApi.deleteByProject(projectId);
      },
    };
  }
}
