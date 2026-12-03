/** Removes workbench runtime files left behind after a purged Scope folder is deleted. */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ScopeLifecycleParticipant } from "@prismshadow/penguin-library-scope/lifecycle";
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
  @Bind("agent.run-dirs") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeDeleted: async (_scope, ctx) => {
        if (ctx.mode !== "purge" || ctx.layout?.runDir === undefined) return;
        await removeBelow(this.paths.root, ctx.layout.runDir).catch(() => undefined);
      },
    };
  }
}
