/** Deletes sessions and schedules belonging to a deleting Project scope. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { Schedules, SessionIndex } from "./session.js";

@Component({
  name: "SessionsScopeParticipant",
  contributes: { "ScopeModule.lifecycle": [{ id: "session.sessions", label: "sessions" }] },
})
export class SessionsScopeParticipant {
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly schedules!: Schedules;
  @Bind("session.sessions") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleting: (scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = ctx.subtreeIds ?? (ctx.scopeId !== undefined ? [ctx.scopeId] : []);
        if (ids.length > 0) this.schedules.deleteByScopeIds(ids);
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) this.sessions.deleteByProject(projectId);
      },
    };
  }
}
