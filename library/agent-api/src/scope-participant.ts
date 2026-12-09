/** Purges Scope-native Agent API settings and keys when a Scope subtree is purged. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { scopeTargetIds, type ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope";
import type { AgentApi } from "./agent-api.js";

@Component({
  name: "AgentApiScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "agent-api.keys", label: "agent API keys" }],
  },
})
export class AgentApiScopeParticipant {
  @Use() private readonly agentApi!: AgentApi;
  @Bind("agent-api.keys") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (_scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = scopeTargetIds(ctx);
        if (ids.length > 0) this.agentApi.deleteByScopeIds(ids);
      },
    };
  }
}
