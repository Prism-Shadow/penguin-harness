/** Deletes trace index rows belonging to a deleting Project scope. */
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
      onScopeDeleting: (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.traceIndex.removeProject(projectId);
      },
    };
  }
}
