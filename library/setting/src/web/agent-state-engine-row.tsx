/**
 * Agent State Engine picker (Settings → General, admin only): selects which Git engine
 * records and reads `agent_state.git` (`auto`, `agent-state-gix`, or `agent-state-gitcl`).
 *
 * Backed by the host's `agent-state-history` plugin-config group, so the server remains the
 * single source of truth for persistence, auto-enabling the selected built-in engine package,
 * and the live engine versions reported inside the dropdown options. Renders immediately on
 * frame 1 (cached across dialog opens, with default options on the first open) so the row
 * never pops in after the rest of General settings.
 */
import { useEffect, useState } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import { PrefRow, Select } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { toastApiError, toneInk, useAuth, useLocale } from "@prismshadow/penguin-web/internal";
import { AGENT_STATE_HISTORY_GROUP } from "./plugin-config-groups";

const DEFAULT_TITLE = "Agent State Engine";
const DEFAULT_TITLE_ZH = "Agent State 引擎";
const DEFAULT_DESCRIPTION =
  "Git engine that records and restores Agent Workbench versions. Auto uses in-process gitoxide by default; switch to host Git CLI when needed.";
const DEFAULT_DESCRIPTION_ZH =
  "用于记录与恢复 Agent 工作台版本的 Git 引擎。自动模式默认优先使用进程内 gitoxide，也可切换为本机 Git 命令行。";
interface EngineOption {
  readonly value: string;
  readonly title?: string;
  readonly titleZh?: string;
}

const DEFAULT_OPTIONS: readonly EngineOption[] = [
  { value: "auto", title: "Auto", titleZh: "自动" },
  { value: "agent-state-gix", title: "gitoxide", titleZh: "gitoxide" },
  { value: "agent-state-gitcl", title: "Git CLI", titleZh: "本机 Git 命令行" },
];

let cachedEntry: PluginConfigEntry | null = null;

function pickLocalized(zh: boolean, en: string | undefined, zhText: string | undefined): string {
  return (zh ? zhText : undefined) ?? en ?? "";
}

function findEntry(entries: readonly PluginConfigEntry[]): PluginConfigEntry | null {
  return entries.find((e) => e.name === AGENT_STATE_HISTORY_GROUP) ?? null;
}

function selectedOf(entry: PluginConfigEntry | null): string {
  const current = entry?.values.engine;
  return typeof current === "string" && current !== "" ? current : "auto";
}

function versionsOf(entry: PluginConfigEntry | null): Record<string, string> {
  const raw = entry?.values.versions;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" && v !== "") out[k] = v;
  }
  return out;
}

function optionLabel(
  value: string,
  baseTitle: string,
  version: string | undefined,
  zh: boolean,
): string {
  if (version === undefined || version === "") return baseTitle;
  if (value === "auto") return zh ? `${baseTitle}（${version}）` : `${baseTitle} (${version})`;
  return version;
}

export function AgentStateEngineRow() {
  const { user } = useAuth();
  const { locale } = useLocale();
  const isAdmin = user?.isAdmin === true;

  const [entry, setEntry] = useState<PluginConfigEntry | null>(() => cachedEntry);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState<string>(() => selectedOf(cachedEntry));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void api
      .adminGetPluginConfig(null)
      .then((res) => {
        if (cancelled) return;
        const found = findEntry(res.plugins);
        cachedEntry = found;
        if (found === null) {
          setMissing(true);
          return;
        }
        setMissing(false);
        setEntry(found);
        setSelected(selectedOf(found));
      })
      .catch(() => {
        if (!cancelled && cachedEntry === null) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin || missing) return null;

  const zh = locale === "zh";
  const prop = entry?.configuration.properties.engine;
  const options: readonly EngineOption[] =
    prop?.type === "enum" && prop.options !== undefined && prop.options.length > 0
      ? prop.options
      : DEFAULT_OPTIONS;

  const versions = versionsOf(entry);
  const label = pickLocalized(
    zh,
    entry?.configuration.title ?? DEFAULT_TITLE,
    entry?.configuration.titleZh ?? DEFAULT_TITLE_ZH,
  );
  const info = pickLocalized(
    zh,
    entry?.configuration.description ?? DEFAULT_DESCRIPTION,
    entry?.configuration.descriptionZh ?? DEFAULT_DESCRIPTION_ZH,
  );
  const firstNotice = entry?.notices?.[0];
  const noticeText =
    firstNotice !== undefined ? pickLocalized(zh, firstNotice.text, firstNotice.textZh) : undefined;
  const hint =
    noticeText !== undefined && noticeText !== "" ? (
      <span className={firstNotice?.tone === "attention" ? toneInk.attention : undefined}>
        {noticeText}
      </span>
    ) : undefined;

  const onChange = (next: string) => {
    if (busy || next === selected) return;
    const prev = selected;
    setSelected(next);
    setBusy(true);
    void api
      .adminPutPluginConfig({ name: AGENT_STATE_HISTORY_GROUP, values: { engine: next } }, null)
      .then(async (res) => {
        let updated = findEntry(res.plugins);
        // When switching auto-enables a built-in engine package, the server re-assembles the
        // module tree during the PUT; a quick re-read picks up the newly active engine version.
        if (next !== "auto") {
          try {
            const refreshed = await api.adminGetPluginConfig(null);
            updated = findEntry(refreshed.plugins) ?? updated;
          } catch {
            // Keep the PUT response entry if the follow-up read fails.
          }
        }
        if (updated !== null) {
          cachedEntry = updated;
          setEntry(updated);
          setSelected(selectedOf(updated));
        }
      })
      .catch((err: unknown) => {
        setSelected(prev);
        toastApiError(err);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <PrefRow label={label} hint={hint} info={info !== "" ? info : undefined}>
      <div className="w-56 min-w-44">
        <Select
          size="sm"
          value={selected}
          disabled={busy || entry === null}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        >
          {options.map((opt) => {
            const base = pickLocalized(zh, opt.title ?? opt.value, opt.titleZh);
            return (
              <option key={opt.value} value={opt.value}>
                {optionLabel(opt.value, base, versions[opt.value], zh)}
              </option>
            );
          })}
        </Select>
      </div>
    </PrefRow>
  );
}
