/**
 * @penguinharness/agent-state-gix — gitoxide for the Agent State repository.
 *
 * Contributes `gixGitEngine` (implementing the unified `GitEngine` / `GitRepo` contract in
 * `./git-engine.ts`): HEAD resolution, tree listing, history walks, tree extraction, and atomic
 * CAS commits all run in native code through gitoxide, in-process — no Git process and no
 * packaged Git to ship. Its commits are the same bytes the real-Git engines write, so the
 * repository never notices which one wrote.
 *
 * Under PRFC-0027, this package is the pure-JS facade: its per-target native `.node` addon is
 * declared via `PluginLibraryModule.deps` (`byFeature: ["target"]`) so desktop builds and the
 * plugin installer select only the host platform's backing package.
 */
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type { GitEngineSource, Plugin } from "@prismshadow/penguin-core/plugin";
import { openGixGitEngine } from "./git-engine.js";

export { gixGitEngine, openGixGitEngine } from "./git-engine.js";
export { hostTargetTriple, loadNative, TARGET_PACKAGES, tryLoadNative } from "./binary.js";

@Component({
  contributes: {
    "DocsModule.entries": [{ id: "agent-state-gix.docs", path: "docs" }],
    // How the Plugins page shows this module (read from ifaces.json, never by booting it).
    "PluginLibraryModule.cards": [
      {
        id: "agent-state-gix.card",
        title: "gitoxide for Agent State",
        titleZh: "Agent State 的 gitoxide 引擎",
        descriptionZh:
          "PenguinHarness 的 Agent State 历史由 gitoxide 进程内写入与读回 Workbench 版本：无 Git 进程、无打包 Git 分发。",
        shortDescription: "Record workbench versions with gitoxide in-process.",
        shortDescriptionZh: "以 gitoxide 进程内记录 Workbench 版本。",
        icon: "icon.svg",
        preinstall: true,
      },
    ],
    // PRFC-0027 conditional native backing packages, resolved statically per host target.
    "PluginLibraryModule.deps": [
      {
        id: "agent-state-gix.deps",
        byFeature: ["target"],
        deps: [
          {
            package: "@penguinharness/agent-state-gix-linux-x64-gnu",
            version: "=0.1.0",
            when: "target:x86_64-unknown-linux-gnu",
          },
          {
            package: "@penguinharness/agent-state-gix-linux-arm64-gnu",
            version: "=0.1.0",
            when: "target:aarch64-unknown-linux-gnu",
          },
          {
            package: "@penguinharness/agent-state-gix-linux-x64-musl",
            version: "=0.1.0",
            when: "target:x86_64-unknown-linux-musl",
          },
          {
            package: "@penguinharness/agent-state-gix-linux-arm64-musl",
            version: "=0.1.0",
            when: "target:aarch64-unknown-linux-musl",
          },
          {
            package: "@penguinharness/agent-state-gix-darwin-arm64",
            version: "=0.1.0",
            when: "target:aarch64-apple-darwin",
          },
          {
            package: "@penguinharness/agent-state-gix-darwin-x64",
            version: "=0.1.0",
            when: "target:x86_64-apple-darwin",
          },
          {
            package: "@penguinharness/agent-state-gix-win32-x64-msvc",
            version: "=0.1.0",
            when: "target:x86_64-pc-windows-msvc",
          },
          {
            package: "@penguinharness/agent-state-gix-win32-arm64-msvc",
            version: "=0.1.0",
            when: "target:aarch64-pc-windows-msvc",
          },
        ],
      },
    ],
    // The engine; its id also names its directory under the data root's `cache/`.
    "AgentStateHistoryModule.engines": [{ id: "agent-state-gix.engine", name: "agent-state-gix" }],
  },
})
export class AgentStateGix {
  @Bind("agent-state-gix.engine") engine!: GitEngineSource;

  setup() {
    this.engine = (host) => openGixGitEngine(host);
  }
}

const plugin: Plugin = { modules: [AgentStateGix] };
export default plugin;
