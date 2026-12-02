/** Deletes usage and error records belonging to a deleting Project scope. */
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
      onScopeDeleting: (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId === undefined) return;
        this.usage.deleteByProject(projectId);
        this.errors.deleteByProject(projectId);
      },
    };
  }
}
