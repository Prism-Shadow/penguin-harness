/**
 * The organization domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the
 * company-mode projections a scope held are the domain's own cache, so the cleanup moves
 * here — the owner drives the cascade through ScopeLifecycle without naming any holder.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data. Nothing here grants or checks access (PRFC-0026): whoever drove the cascade has
 * already established the right to delete.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { OrgCache } from "./organization.js";

@Component({
  name: "OrgCacheScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "organization.cache", label: "organization cache" }],
  },
})
export class OrgCacheScopeParticipant {
  @Use() private readonly orgCache!: OrgCache;
  @Bind("organization.cache") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.orgCache.deleteProject(projectId);
      },
    };
  }
}
