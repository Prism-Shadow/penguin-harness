/** Drops unsent UI drafts belonging to any unlinked or purged Scope subtree. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import type { UserDraftsStore } from "./account-data.js";

@Component({
  name: "DraftsScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "account-data.drafts", label: "user drafts", order: 20 }],
  },
})
export class DraftsScopeParticipant {
  @Use() private readonly drafts!: UserDraftsStore;
  @Bind("account-data.drafts") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (_scope, ctx) => {
        const ids = ctx.subtreeIds ?? (ctx.scopeId !== undefined ? [ctx.scopeId] : []);
        if (ids.length > 0) this.drafts.deleteByScopeIds(ids);
      },
    };
  }
}
