/**
 * The account-data domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the
 * drafts users have not sent yet die with the scope that held their Sessions. This is the
 * participant Project deletion used to reach for directly — the store lives here, so the
 * cleanup moves to the domain that owns the data, and the owner drives the cascade through
 * ScopeLifecycle without naming any holder.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data: it reads the Session index to find the Sessions' drafts, so it must go before the
 * sessions participant's rows go — the contribution order (the account-data group sits
 * above the session runtime in the tree) is that order. Nothing here grants or checks
 * access (PRFC-0026): whoever drove the cascade has already established the right to
 * delete.
 */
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
