/** Purges Scope-native usage and error records when a Scope subtree is purged. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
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
      onScopeDeleting: (_scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = ctx.subtreeIds ?? (ctx.scopeId !== undefined ? [ctx.scopeId] : []);
        if (ids.length === 0) return;
        this.usage.deleteByScopeIds(ids);
        this.errors.deleteByScopeIds(ids);
      },
    };
  }
}
