/** Deletes organization cache rows belonging to a deleting Project scope. */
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
      onScopeDeleting: (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.orgCache.deleteProject(projectId);
      },
    };
  }
}
