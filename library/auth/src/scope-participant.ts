/** Deletes chat and session drafts belonging to a deleting Project scope (before sessions are removed). */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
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
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.drafts.deleteByProject(projectId);
      },
    };
  }
}
