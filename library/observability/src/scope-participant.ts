/**
 * The observability domain's stake in a scope's deletion (PRFC-0029's lifecycle slot):
 * the usage rows and recorded errors are the domain's own data, so the cleanup moves here
 * — the owner drives the cascade through ScopeLifecycle without naming any holder.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data. Nothing here grants or checks access (PRFC-0026): whoever drove the cascade has
 * already established the right to delete.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { ErrorLog, UsageStore } from "./observability.js";

@Component({
  name: "ObservabilityScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "observability.records", label: "usage and errors" }],
  },
})
export class ObservabilityScopeParticipant {
  @Use() private readonly usage!: UsageStore;
  @Use() private readonly errors!: ErrorLog;
  @Bind("observability.records") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId === undefined) return;
        this.usage.deleteByProject(projectId);
        this.errors.deleteByProject(projectId);
      },
    };
  }
}
