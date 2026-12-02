/**
 * The trace domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the index
 * rows describing a scope's Trace files are the domain's own data — they describe files
 * the owner's removal takes with the Project folder — so the cleanup moves here and the
 * owner drives the cascade through ScopeLifecycle without naming any holder.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data, keeping the order the inline path used. Nothing here grants or checks access
 * (PRFC-0026): whoever drove the cascade has already established the right to delete.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { TraceIndex } from "./trace.js";

@Component({
  name: "TraceIndexScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "trace.index", label: "trace index" }],
  },
})
export class TraceIndexScopeParticipant {
  @Use() private readonly traceIndex!: TraceIndex;
  @Bind("trace.index") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.traceIndex.removeProject(projectId);
      },
    };
  }
}
