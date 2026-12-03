/** Deletes sessions and schedules belonging to a deleting Scope. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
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
      onScopeDeleting: (_scope, ctx) => {
        if (ctx.mode !== "purge") return;
        const ids = ctx.subtreeIds ?? (ctx.scopeId !== undefined ? [ctx.scopeId] : []);
        if (ids.length === 0) return;
        this.schedules.deleteByScopeIds(ids);
        this.sessions.deleteByScopeIds(ids);
      },
    };
  }
}
