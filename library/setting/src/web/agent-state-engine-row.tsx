/**
 * Settings › Developer, the Git that keeps the versions of every Agent's Workbench (admin only, as
 * the whole page is): Auto, gitoxide, or the Git installed on the server's computer.
 *
 * The server owns the choice (its `agent-state-history` group): it saves it, turns on the engine's
 * built-in plugin, and says which engines answer, each with its version. A chosen engine that does
 * not answer is not refused: another one stands in, and the row's status says both. The words are
 * ours; an engine this build doesn't know keeps the name the server gives it.
 *
 * The choice applies on the pick. Until the server has answered, the row stands with no choice in
 * it, so it never shows a value that then changes.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import * as api from "@prismshadow/penguin-web/internal";
import { failureNode, S, useInstantSetting, useLocale } from "@prismshadow/penguin-web/internal";
import { GitBranchIcon } from "kubai-icons-react/line";
import { AGENT_STATE_HISTORY_GROUP } from "./plugin-config-groups";
import { SettingsCard, SettingsSelectRow } from "./settings-kit";

const AUTO = "auto";
/** The waits before asking again whether an engine just chosen has started. */
const STARTING_MS = [0, 500, 1500];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const groupOf = (entries: readonly PluginConfigEntry[]): PluginConfigEntry | null =>
  entries.find((entry) => entry.name === AGENT_STATE_HISTORY_GROUP) ?? null;

function chosenIn(entry: PluginConfigEntry | null): string {
  const engine = entry?.values.engine;
  return typeof engine === "string" && engine !== "" ? engine : AUTO;
}

/** The version of each engine that answers, and under `auto` the one Auto takes. */
function versionsIn(entry: PluginConfigEntry): Readonly<Record<string, unknown>> {
  const versions = entry.values.versions;
  return typeof versions === "object" && versions !== null
    ? (versions as Record<string, unknown>)
    : {};
}

function engineChoices(entry: PluginConfigEntry, zh: boolean) {
  const words = S.settings.versionEngine;
  const known: Readonly<Record<string, string>> = {
    [AUTO]: words.auto,
    "agent-state-gix": words.gitoxide,
    "agent-state-gitcl": words.systemGit,
  };
  const field = entry.configuration.properties.engine;
  return (field?.options ?? []).map((option) => ({
    value: option.value,
    label:
      known[option.value] ?? (zh ? option.titleZh : undefined) ?? option.title ?? option.value,
  }));
}

/** What keeps the versions now: the chosen engine, the one that stands in for it, or none. */
function engineStatus(entry: PluginConfigEntry, choices: ReturnType<typeof engineChoices>) {
  const words = S.settings.versionEngine;
  const chosen = chosenIn(entry);
  const versions = versionsIn(entry);
  const own = versions[chosen];
  if (typeof own === "string") return words.inUse(own);
  // The one that stands in is the one Auto takes: the server picks both by the same order.
  const standIn = versions[AUTO];
  if (typeof standIn !== "string") return words.none;
  return words.standsIn(choices.find((c) => c.value === chosen)?.label ?? chosen, standIn);
}

export function AgentStateEngineCard() {
  const words = S.settings.versionEngine;
  const zh = useLocale().locale === "zh";
  /** The server's group; undefined until it has answered, null when it has no such group. */
  const [entry, setEntry] = useState<PluginConfigEntry | null | undefined>(undefined);
  const [error, setError] = useState<ReactNode>(undefined);

  useEffect(() => {
    let left = false;
    api.adminGetPluginConfig(null).then(
      (res) => {
        if (!left) setEntry(groupOf(res.plugins));
      },
      (e: unknown) => {
        if (!left) setError(failureNode(e, { what: "the version engine could not be read" }));
      },
    );
    return () => {
      left = true;
    };
  }, []);

  const engine = useInstantSetting(chosenIn(entry ?? null), async (next: string) => {
    const saved = await api.adminPutPluginConfig(
      { name: AGENT_STATE_HISTORY_GROUP, values: { engine: next } },
      null,
    );
    setEntry(groupOf(saved.plugins));
    if (next === AUTO) return;
    // The save may only now start its plugin, which answers a moment later. The choice is saved
    // either way, so a read that fails here says nothing about it.
    for (const ms of STARTING_MS) {
      await wait(ms);
      const group = await api.adminGetPluginConfig(null).then(
        (res) => groupOf(res.plugins),
        () => null,
      );
      if (group === null) return;
      setEntry(group);
      if (versionsIn(group)[next] !== undefined) return;
    }
  });

  if (entry === null) return null;
  const choices = entry === undefined ? [] : engineChoices(entry, zh);
  return (
    <SettingsCard title={words.card} description={S.settingsPage.scopeServer}>
      <SettingsSelectRow
        anchor="version-engine"
        icon={GitBranchIcon}
        label={words.label}
        description={words.hint}
        status={
          entry === undefined
            ? // The line's room, so the row is as tall once the server has answered.
              error === undefined && "\u00a0"
            : engine.busy
              ? words.switching
              : engineStatus(entry, choices)
        }
        error={error}
        value={engine.value}
        options={choices}
        disabled={engine.busy}
        onChange={(next) => void engine.set(next)}
      />
    </SettingsCard>
  );
}
