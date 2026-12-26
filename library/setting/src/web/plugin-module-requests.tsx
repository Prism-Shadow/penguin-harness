/**
 * The list on the Plugins group's module requests page (module-requests-page.tsx), the
 * administrator's: every ask to run a library plugin's server module on the server on screen, and
 * what was decided — one row each, newest waiting first. Members leave a request when they install a plugin whose module this server does
 * not run and the build does not ship; a built-in module, or one the administrator installed,
 * is recorded here as enabled the moment it is.
 *
 * A row is one line: the plugin's tile and name — the plugin library's, else the plugin index's
 * (a package of server modules alone, which the library does not list: a sandbox backend, the
 * backup plugin), else its package's name; the list waits for both reads, so a name is drawn
 * once and never changes — then how it stands — waiting, or enabled and
 * how (built in, by the administrator, approved), or declined — and after it the Project the ask
 * came from, who asked and when, then the actions:
 *
 * - waiting: Enable (lists it for that Project on this server and loads it) and Decline;
 * - enabled: Stop, which asks first — it takes the module off this server's own table of every
 *   Project and keeps installs from bringing it back, while what the Agents carry stays;
 * - declined: Enable.
 *
 * A module behind a system app reads "System app, built in" and has no action: it always runs,
 * and the server refuses to stop it. A preinstalled module's row belongs to every Project, so it
 * names none. A waiting row whose Project is gone can only be declined. The server answers each
 * decision with the whole list, which every reader of it takes at once (lib/plugin-modules.ts);
 * a stop that leaves the module running — a Project's shared table still lists it — says which
 * Projects. The list follows the page's machine picker: requests are kept by each server. A
 * server whose list cannot be read (a machine out of reach, or too old to keep requests) says so
 * in one line instead of an empty list. The page's heading names the list, so it draws no title
 * of its own.
 */
import { useEffect, useState } from "react";
import type {
  PluginIndexEntry,
  PluginItem,
  PluginModuleRequest,
  PluginModuleRequestsResponse,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  ConfirmModal,
  ICONS,
  ListRow,
  NoticeStrip,
  SettingsList,
  StatusMark,
  toastAttention,
  toastSuccess,
  type ToneName,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import {
  formatRelativeLong,
  acceptPluginModuleRequests,
  usePluginModuleRequests,
  localizedText,
  S,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { webLocale } from "@prismshadow/penguin-web-plugin";

/** Waiting rows first, newest first; then decided ones, the latest decision first. */
function ordered(requests: readonly PluginModuleRequest[]): PluginModuleRequest[] {
  const at = (r: PluginModuleRequest) => r.decidedAt ?? r.requestedAt;
  return [...requests].sort((a, b) => {
    const waiting = Number(b.decision === null) - Number(a.decision === null);
    return waiting !== 0 ? waiting : at(b).localeCompare(at(a));
  });
}

/** How a row stands, as a status mark: its glyph, tone, word and what it means on hover. */
function stateOf(row: PluginModuleRequest): {
  glyph: string;
  tone?: ToneName;
  label: string;
  hint: string;
} {
  const words = S.settings.moduleRequests;
  if (row.systemApp === true) {
    return {
      glyph: ICONS.checkCircle,
      tone: "success",
      label: words.systemApp,
      hint: words.systemAppHint,
    };
  }
  if (row.decision === null) {
    return { glyph: ICONS.hand, tone: "attention", label: words.waiting, hint: words.waitingHint };
  }
  if (row.decision === "declined") {
    return { glyph: ICONS.stopCircle, label: words.declined, hint: words.declinedHint };
  }
  const via = row.via ?? "admin";
  return {
    glyph: ICONS.checkCircle,
    tone: "success",
    label: words.via[via],
    hint: words.viaHint[via],
  };
}

export function PluginModuleRequests({
  machine,
  machineName,
}: {
  machine: string | null;
  /** The picked machine's name, for the line that says its list could not be read. */
  machineName?: string;
}) {
  // The language on screen, as the dictionary switch tells it: the Settings dialog also renders
  // outside the app's providers (a test, the gallery).
  const locale = webLocale();
  const ledger = usePluginModuleRequests(machine, true);
  /**
   * The library of the server on screen, by plugin name: each row's tile and display name. Null
   * until read (empty when it could not be): the rows wait for it, so a name never changes.
   */
  const [library, setLibrary] = useState<ReadonlyMap<string, PluginItem> | null>(null);
  /**
   * The plugin index of the server on screen, by package: the tile and display name of a module
   * the library does not list (a package of server modules alone). Null until read, as above.
   */
  const [index, setIndex] = useState<ReadonlyMap<string, PluginIndexEntry> | null>(null);
  /** The package a decision is running for. */
  const [busy, setBusy] = useState<string | null>(null);
  /** The enabled row whose stop waits for its confirmation. */
  const [stopping, setStopping] = useState<PluginModuleRequest | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLibrary(null);
    void api.getPluginLibrary(machine).then(
      (res) => {
        if (cancelled) return;
        setLibrary(new Map(res.groups.flatMap((g) => g.plugins).map((p) => [p.name, p])));
      },
      // Without the library a row names its plugin by its name and draws the puzzle tile.
      () => {
        if (!cancelled) setLibrary(new Map());
      },
    );
    return () => {
      cancelled = true;
    };
  }, [machine]);

  useEffect(() => {
    let cancelled = false;
    setIndex(null);
    void api.getPluginIndex(machine).then(
      (res) => {
        if (cancelled) return;
        setIndex(new Map(res.plugins.map((entry) => [entry.name, entry])));
      },
      // Without the index such a row names its plugin by its name and draws the puzzle tile.
      () => {
        if (!cancelled) setIndex(new Map());
      },
    );
    return () => {
      cancelled = true;
    };
  }, [machine]);

  // A server that cannot answer (a machine out of reach, or too old to keep requests) says so
  // rather than showing an empty list.
  if (ledger.value === null && ledger.error !== null) {
    return (
      <NoticeStrip tone="attention" as="p" className="rounded-md px-3 py-2 text-xs">
        {S.settings.moduleRequests.unreadable(machineName ?? null, ledger.error)}
      </NoticeStrip>
    );
  }

  /** What names a row's plugin: the library's plugin, else the index's entry for its package. */
  const displayOf = (row: PluginModuleRequest): PluginItem | PluginIndexEntry | undefined =>
    library?.get(row.plugin) ?? index?.get(row.package);
  const titleOf = (row: PluginModuleRequest) => {
    const plugin = displayOf(row);
    return plugin === undefined
      ? row.plugin
      : localizedText(locale, plugin.title || row.plugin, plugin.titleZh);
  };
  const words = S.settings.moduleRequests;

  const decide = async (row: PluginModuleRequest, decision: "enable" | "decline") => {
    setBusy(row.package);
    let res: PluginModuleRequestsResponse;
    try {
      res = await api.adminDecidePluginModule({ package: row.package, decision }, machine);
    } catch (e) {
      toastApiError(e);
      setBusy(null);
      return;
    }
    acceptPluginModuleRequests(machine, res);
    setBusy(null);
    setStopping(null);
    const title = titleOf(row);
    const still = res.stillListedBy ?? [];
    if (still.length > 0) {
      toastAttention(words.stillListed(title, still.map((p) => p.projectName).join(words.sep)));
    } else if (decision === "enable") toastSuccess(words.enabledToast(title));
    else if (row.decision === "enabled") toastSuccess(words.stoppedToast(title));
    else toastSuccess(words.declinedToast(title));
  };

  const actionsOf = (row: PluginModuleRequest) => {
    const title = titleOf(row);
    const button = (label: string, run: () => void) => (
      <Button
        key={label}
        size="sm"
        variant="secondary"
        loading={busy === row.package}
        disabled={busy !== null}
        aria-label={`${label} ${title}`}
        onClick={run}
      >
        {label}
      </Button>
    );
    if (row.systemApp === true) return null;
    if (row.decision === "enabled") return button(words.stop, () => setStopping(row));
    // A package asked for before it was on this server (a member's 「安装到 Agent」): it is
    // installed on the server from the Plugins page first; until then Enable waits, saying so.
    const enable =
      row.projectId === null ? null : row.onServer === false ? (
        <Button
          key="enable"
          size="sm"
          variant="secondary"
          disabled
          title={S.plugins.installModel.requestNotOnServer}
          data-tooltip-extra
          aria-label={`${words.enable} ${title}`}
        >
          {words.enable}
        </Button>
      ) : (
        button(words.enable, () => void decide(row, "enable"))
      );
    if (row.decision === "declined") return enable;
    return (
      <>
        {enable}
        {button(words.decline, () => void decide(row, "decline"))}
      </>
    );
  };

  const metaOf = (row: PluginModuleRequest) =>
    [
      ...(row.preinstalled === true && row.projectId === null
        ? []
        : [row.projectName ?? words.projectGone]),
      row.requestedBy === "" ? words.system : (row.requestedByName ?? row.requestedBy),
      formatRelativeLong(row.decidedAt ?? row.requestedAt, locale),
    ].join(" · ");

  const rows = ordered(ledger.value?.requests ?? []);
  return (
    <>
      <SettingsList
        label={words.title}
        loading={ledger.value === null || library === null || index === null}
        skeletonRows={1}
        empty={words.empty}
      >
        {rows.map((row) => {
          const plugin = displayOf(row);
          const state = stateOf(row);
          return (
            <ListRow
              key={row.package}
              as="li"
              leading={
                <SkillTile
                  icon={plugin?.icon}
                  colorIcon={plugin?.colorIcon}
                  name={row.plugin}
                  fallback={ICONS.puzzle}
                  size={28}
                  glyph={16}
                />
              }
              title={titleOf(row)}
              titleTrail={
                <span className="text-xs text-fg-muted">
                  <StatusMark
                    glyph={state.glyph}
                    {...(state.tone !== undefined ? { tone: state.tone } : {})}
                    label={state.label}
                    hint={state.hint}
                  />
                </span>
              }
              meta={metaOf(row)}
              trailing={actionsOf(row)}
            />
          );
        })}
      </SettingsList>
      <ConfirmModal
        open={stopping !== null}
        title={stopping === null ? "" : words.stopTitle(titleOf(stopping))}
        tone="danger"
        confirmLabel={words.stop}
        cancelLabel={S.common.cancel}
        busy={busy !== null}
        onClose={() => {
          if (busy === null) setStopping(null);
        }}
        onConfirm={() => {
          if (stopping !== null) void decide(stopping, "decline");
        }}
      >
        <p className="text-sm text-fg-muted">
          {stopping === null ? "" : words.stopBody(titleOf(stopping))}
        </p>
      </ConfirmModal>
    </>
  );
}
