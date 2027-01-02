/**
 * Server-global setting for the Agent State Git engine (`agent_state.git`).
 *
 * Stored in `PluginConfig` under the `"agent-state-history"` group, drawn in Settings -> General
 * (`agent-state-engine-row.tsx`). Defaults to `"auto"`, which prefers in-process gitoxide
 * (`agent-state-gix`) when available and falls back to any other ready engine (such as
 * `agent-state-gitcl`). Selecting a built-in engine whose plugin is not yet enabled enables it
 * automatically on save.
 */
import { Bind, Component, Module, Use } from "@prismshadow/penguin-core/kernel";
import type { PluginConfig } from "@prismshadow/penguin-library-plugin/config";
import type { SettingsGroupStatus } from "@prismshadow/penguin-library-plugin/config-page";
import type { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { PluginConfigNotice } from "@prismshadow/penguin-library-plugin/types";
import type { AgentStateEngines } from "./engines.js";
import { DEFAULT_PREFERRED_ENGINE } from "./engines.js";

export const AGENT_STATE_HISTORY_GROUP = "agent-state-history";

/** Known built-in engine plugin packages keyed by engine contribution name. */
const ENGINE_PACKAGES: Readonly<Record<string, string>> = {
  "agent-state-gix": "@penguinharness/agent-state-gix",
  "agent-state-gitcl": "@penguinharness/agent-state-gitcl",
};

function preferredEngineOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "auto") return null;
  return trimmed;
}

/** Strips trailing backend tags like " (gitoxide)" or " (cli plumbing)" to report version only. */
function cleanEngineVersion(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

@Component({
  contributes: {
    "PluginConfigProvider.groups": [
      {
        id: "agent-state-history",
        order: 4,
        title: "Agent State Engine",
        titleZh: "Agent State 引擎",
        description:
          "Git engine that records and restores Agent Workbench versions. Auto uses in-process gitoxide by default; switch to host Git CLI when needed.",
        descriptionZh:
          "用于记录与恢复 Agent 工作台版本的 Git 引擎。自动模式默认优先使用进程内 gitoxide，也可切换为本机 Git 命令行。",
        properties: {
          engine: {
            type: "enum",
            title: "Git engine",
            titleZh: "Git 引擎",
            description:
              "Preferred Git engine for agent_state.git. Both engines write byte-compatible Git repositories and can be switched freely.",
            descriptionZh:
              "用于读写 agent_state.git 的优先 Git 引擎。两个引擎写入完全字节兼容的 Git 仓库，可随时自由切换。",
            default: "auto",
            options: [
              { value: "auto", title: "Auto", titleZh: "自动" },
              { value: "agent-state-gix", title: "gitoxide", titleZh: "gitoxide" },
              { value: "agent-state-gitcl", title: "Git CLI", titleZh: "本机 Git 命令行" },
            ],
          },
        },
      },
    ],
  },
})
export class AgentStateHistorySettings {
  @Use() private readonly pluginConfig!: PluginConfig;
  @Use() private readonly engines!: AgentStateEngines;

  setup(): void {
    const apply = (values: Record<string, unknown>): void => {
      this.engines.setPreferred(preferredEngineOf(values.engine));
    };
    apply(this.pluginConfig.get(AGENT_STATE_HISTORY_GROUP));
    this.pluginConfig.watch(AGENT_STATE_HISTORY_GROUP, apply);
  }
}

@Component({
  contributes: {
    "PluginConfigPage.status": [{ id: "agent-state-history.status", group: "agent-state-history" }],
  },
})
export class AgentStateHistorySettingsStatus {
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly pluginModules!: PluginModules;
  @Bind("agent-state-history.status") status!: SettingsGroupStatus;

  setup(): void {
    this.status = {
      derive: (values) => {
        const st = this.engines.status();
        const versions: Record<string, string> = {};
        for (const r of st.ready) {
          const v = cleanEngineVersion(r.label);
          if (v !== "") versions[r.name] = v;
        }
        const autoEngine = st.ready.find((r) => r.name === DEFAULT_PREFERRED_ENGINE) ?? st.ready[0];
        if (autoEngine !== undefined) {
          const v = cleanEngineVersion(autoEngine.label);
          if (v !== "") versions.auto = v;
        }
        return { ...values, versions };
      },
      notices: (stored): PluginConfigNotice[] => {
        const notices: PluginConfigNotice[] = [];
        const desired = preferredEngineOf(stored.engine);
        const st = this.engines.status();

        if (st.active !== null) {
          if (desired !== null && st.active.name !== desired) {
            const activeVersion = cleanEngineVersion(st.active.label);
            notices.push({
              tone: "attention",
              text: `Selected ${desired} is not ready on this server; falling back to ${activeVersion}.`,
              textZh: `所选引擎 ${desired} 尚未就绪，当前回退使用 ${activeVersion}。`,
            });
          }
        } else {
          notices.push({
            tone: "attention",
            text: "No Agent State Git engine is ready. Workbench version history cannot be recorded or read until an engine plugin is enabled.",
            textZh:
              "当前没有就绪的 Agent State Git 引擎。在启用引擎插件前，无法记录或读取工作台版本历史。",
          });
        }

        for (const f of st.failed) {
          notices.push({
            tone: "attention",
            text: `${f.name}: ${f.reason}`,
            textZh: `${f.name}：${f.reason}`,
          });
        }
        return notices;
      },
      saved: async (): Promise<void> => {
        const st = this.engines.status();
        const desired = st.preferred;
        if (desired === null) return;
        const loaded = st.ready.some((r) => r.name === desired) || st.pending.includes(desired);
        if (loaded) return;
        const pkg = ENGINE_PACKAGES[desired];
        if (pkg === undefined) return;
        await this.pluginModules.enableBuiltinPackage(pkg);
      },
    };
  }
}

/** Agent State Git engine preference settings group and live engine status reporter. */
@Module({
  children: [AgentStateHistorySettings, AgentStateHistorySettingsStatus],
  exports: [],
})
export class AgentStateHistorySettingsModule {}
