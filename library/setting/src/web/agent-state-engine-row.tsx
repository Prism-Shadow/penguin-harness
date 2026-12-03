/**
 * Agent State Git engine picker (Settings → General, admin only): selects which Git engine
 * records and reads `agent_state.git` (`auto`, `agent-state-gix`, or `agent-state-gitcl`).
 *
 * Backed by the host's `agent-state-history` plugin-config group, so the server remains the
 * single source of truth for labels, options, persistence, auto-enabling the selected built-in
 * engine package, and the live engine version reported inside the dropdown options. Applies
 * immediately on change, matching the rest of General settings.
 */
import { useEffect, useState } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import { PrefRow, Select } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { toastApiError, toneInk, useAuth, useLocale } from "@prismshadow/penguin-web/internal";
import { AGENT_STATE_HISTORY_GROUP } from "./plugin-config-groups";

function pickLocalized(zh: boolean, en: string | undefined, zhText: string | undefined): string {
  return (zh ? zhText : undefined) ?? en ?? "";
}

function findEntry(entries: readonly PluginConfigEntry[]): PluginConfigEntry | null {
  return entries.find((e) => e.name === AGENT_STATE_HISTORY_GROUP) ?? null;
}

function versionsOf(entry: PluginConfigEntry): Record<string, string> {
  const raw = entry.values.versions;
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

  const [entry, setEntry] = useState<PluginConfigEntry | null>(null);
  const [selected, setSelected] = useState<string>("auto");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void api
      .adminGetPluginConfig(null)
      .then((res) => {
        if (cancelled) return;
        const found = findEntry(res.plugins);
        if (found === null) return;
        setEntry(found);
        const current = found.values.engine;
        setSelected(typeof current === "string" && current !== "" ? current : "auto");
      })
      .catch(() => {
        // Non-critical in General: omit the row if the server does not expose it.
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin || entry === null) return null;

  const zh = locale === "zh";
  const prop = entry.configuration.properties.engine;
  const options = prop?.type === "enum" ? prop.options : undefined;
  if (options === undefined || options.length === 0) return null;

  const versions = versionsOf(entry);
  const label = pickLocalized(zh, entry.configuration.title, entry.configuration.titleZh);
  const info = pickLocalized(
    zh,
    entry.configuration.description,
    entry.configuration.descriptionZh,
  );
  const firstNotice = entry.notices?.[0];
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
          setEntry(updated);
          const v = updated.values.engine;
          setSelected(typeof v === "string" && v !== "" ? v : next);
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
          disabled={busy}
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
