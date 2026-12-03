/**
 * Agent State Git engine settings (`PluginConfigProvider.groups` + `PluginConfigPage.status`):
 * lets administrators inspect which Git engine currently records Workbench versions and switch
 * between in-process gitoxide (`agent-state-gix`, default) and host Git CLI (`agent-state-gitcl`)
 * from the Settings dialog without editing `.project_config.toml` by hand.
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { PluginConfigNotice } from "../api/types.js";
import { PluginConfig } from "@prismshadow/penguin-library-plugin/config";
import type { SettingsGroupStatus } from "@prismshadow/penguin-library-plugin/config-page";
import { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import { AgentStateEngines, AgentStateHistoryModule } from "./engines.js";

/** Settings group id for Agent State Git engine selection. */
export const AGENT_STATE_HISTORY_GROUP = "agent-state-history";

const ENGINE_PACKAGES: Readonly<Record<string, string>> = {
  "agent-state-gix": "@penguinharness/agent-state-gix",
  "agent-state-gitcl": "@penguinharness/agent-state-gitcl",
};

/** Normalizes the stored `engine` value into an engine contribution name, or `null` for auto. */
export function preferredEngineOf(value: unknown): string | null {
  if (value === "agent-state-gix" || value === "agent-state-gitcl") return value;
  return null;
}

@Component({
  contributes: {
    "PluginConfigProvider.groups": [
      {
        id: "agent-state-history",
        order: 4,
        title: "Agent State History",
        titleZh: "Agent State 历史引擎",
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
              {
                value: "auto",
                title: "Auto (default: gitoxide)",
                titleZh: "自动（默认优先 gitoxide）",
              },
              {
                value: "agent-state-gix",
                title: "gitoxide (in-process)",
                titleZh: "gitoxide 进程内引擎（agent-state-gix）",
              },
              {
                value: "agent-state-gitcl",
                title: "Git CLI (host git)",
                titleZh: "本机 Git 命令行（agent-state-gitcl）",
              },
            ],
          },
        },
      },
    ],
  },
})
export class AgentStateHistorySettings {
  @Use() private readonly pluginConfig!: PluginConfig;
  @Use(AgentStateHistoryModule) private readonly engines!: AgentStateEngines;

  setup(): void {
    const apply = (values: Record<string, unknown>): void => {
      this.engines.setPreferred?.(preferredEngineOf(values.engine));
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
  @Use(AgentStateHistoryModule) private readonly engines!: AgentStateEngines;
  @Use() private readonly pluginModules!: PluginModules;
  @Bind("agent-state-history.status") status!: SettingsGroupStatus;

  setup(): void {
    let enabledJustNow: string | null = null;
    this.status = {
      notices: (stored): PluginConfigNotice[] => {
        const notices: PluginConfigNotice[] = [];
        const desired = preferredEngineOf(stored.engine);
        const st = this.engines.status?.();
        if (st === undefined) return notices;

        if (enabledJustNow !== null && enabledJustNow === desired) {
          const pkg = ENGINE_PACKAGES[desired] ?? desired;
          notices.push({
            tone: "muted",
            text: `Enabled ${pkg}. Active engine switched to ${desired}.`,
            textZh: `已自动启用 ${pkg}，当前引擎已切换为 ${desired}。`,
          });
          return notices;
        }

        if (st.active !== null) {
          if (desired !== null && st.active.name !== desired) {
            notices.push({
              tone: "attention",
              text: `Selected ${desired} is not ready on this server; currently falling back to ${st.active.label}.`,
              textZh: `所选引擎 ${desired} 尚未就绪，当前回退使用 ${st.active.label}。`,
            });
          } else {
            notices.push({
              tone: "muted",
              text: `Active engine: ${st.active.label}.`,
              textZh: `当前生效引擎：${st.active.label}。`,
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
        enabledJustNow = null;
        const st = this.engines.status?.();
        const desired = st?.preferred ?? null;
        if (desired === null) return;
        const loaded =
          st !== undefined &&
          (st.ready.some((r) => r.name === desired) || st.pending.includes(desired));
        if (loaded) return;
        const pkg = ENGINE_PACKAGES[desired];
        if (pkg === undefined) return;
        const enabled = await this.pluginModules.enableBuiltinPackage?.(pkg);
        if (enabled === true) enabledJustNow = desired;
      },
    };
  }
}
