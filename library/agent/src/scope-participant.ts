/**
 * The agent domain's stake in a scope's deletion (PRFC-0029's lifecycle slot): the
 * workbench runtime files the Agents left behind — sockets, locks, at a short path under
 * the root (core's runDir) — are the domain's own leftovers, so the sweep moves here. The
 * owner drives the cascade through ScopeLifecycle without naming any holder, and this
 * package keeps no import of library/project.
 *
 * The participant runs in the deleted phase, after the owner removed the scope's own
 * folder: the run-time files are exactly what the removal left behind, and cleanup is
 * best-effort — one broken sweep must not hide the others' work. A link where a level
 * belongs is left alone rather than followed; the deletion stands.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { projectRunDir } from "@prismshadow/penguin-core";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
import { scopeContainerOf } from "@prismshadow/penguin-library-scope/scope";
import type { ServerDataRoot } from "@prismshadow/penguin-library-scope/server-identity";
import type { AgentPaths } from "./ports.js";
import { removeBelow } from "./workbench-dirs.js";

@Component({
  name: "AgentRunDirsScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "agent.run-dirs", label: "workbench run dirs" }],
  },
})
export class AgentRunDirsScopeParticipant {
  @Use() private readonly paths!: AgentPaths;
  @Use() private readonly dataRoot!: ServerDataRoot;
  @Bind("agent.run-dirs") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleted: async (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId === undefined) return;
        await removeBelow(this.paths.root, projectRunDir(this.dataRoot.root, projectId)).catch(
          () => undefined,
        );
      },
    };
  }
}
