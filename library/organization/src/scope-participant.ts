/** Purges Scope-native organization cache rows when a Scope subtree is purged. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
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
      onScopeDeleting: (_scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = ctx.subtreeIds ?? (ctx.scopeId !== undefined ? [ctx.scopeId] : []);
        if (ids.length > 0) this.orgCache.deleteByScopeIds(ids);
      },
    };
  }
}
