/**
 * The sessions domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the
 * Session rows and the schedules that outlive them are the domain's own data, so the
 * cleanup moves here — the owner drives the cascade through ScopeLifecycle without naming
 * any holder, and this package drops its ProjectLifecycle import.
 *
 * The participant runs in the deleting phase, before the owner removes the scope's own
 * data. Nothing here grants or checks access (PRFC-0026): whoever drove the cascade has
 * already established the right to delete.
 */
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
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId === undefined) return;
        this.sessions.deleteByProject(projectId);
        this.schedules.deleteByProject(projectId);
      },
    };
  }
}
