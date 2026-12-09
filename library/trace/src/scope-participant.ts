/** Purges Scope-native trace index rows when a Scope subtree is purged. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { scopeTargetIds, type ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope";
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
      onScopeDeleting: (_scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = scopeTargetIds(ctx);
        if (ids.length > 0) this.traceIndex.removeScopeIds(ids);
      },
    };
  }
}
