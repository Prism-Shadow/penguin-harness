/**
 * The list on the module requests page, the administrator's: every ask to run a library plugin's
 * server module on the server on screen, and what was decided, one row each. Members leave a request
 * when they install a plugin whose module this server does not run; a built-in module, or one the
 * administrator installed, is recorded here as enabled the moment it is.
 *
 * Stop asks first: it takes the module off this server's own table and keeps installs from bringing
 * it back, while what the Agents carry stays. A module behind a system app always runs. A stop that
 * leaves the module running, since a Project's shared table still lists it, says which Projects.
 */
import { useEffect, useState } from "react";
import type {
  PluginIndexEntry,
  PluginItem,
  PluginModuleRequest,
  PluginModuleRequestsResponse,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Alert,
  AlertDescription,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  InsetGroup,
  InsetGroupContent,
  ItemTitle,
  Spinner,
  Status,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type RunStatus,
  toast,
} from "@prismshadow/penguin-kit";
import { InboxIcon, TriangleAlertIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  formatRelativeLong,
  acceptPluginModuleRequests,
  usePluginModuleRequests,
  localizedText,
  PluginIcon,
  S,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import { ConfirmDialog, RowMedia, SettingsRowSkeleton } from "./settings-kit";

/** Waiting rows first, newest first; then decided ones, the latest decision first. */
function ordered(requests: readonly PluginModuleRequest[]): PluginModuleRequest[] {
  const at = (r: PluginModuleRequest) => r.decidedAt ?? r.requestedAt;
  return [...requests].sort((a, b) => {
    const waiting = Number(b.decision === null) - Number(a.decision === null);
    return waiting !== 0 ? waiting : at(b).localeCompare(at(a));
  });
}

/** How a row stands: the kit's status, our word, and what it means on hover. */
function stateOf(row: PluginModuleRequest): { status: RunStatus; label: string; hint: string } {
  const words = S.settings.moduleRequests;
  if (row.systemApp === true) {
    return { status: "success", label: words.systemApp, hint: words.systemAppHint };
  }
  if (row.decision === null) {
    return { status: "pending", label: words.waiting, hint: words.waitingHint };
  }
  if (row.decision === "declined") {
    return { status: "stopped", label: words.declined, hint: words.declinedHint };
  }
  const via = row.via ?? "admin";
  return { status: "success", label: words.via[via], hint: words.viaHint[via] };
}

export function PluginModuleRequests({
  machine,
  machineName,
}: {
  machine: string | null;
  /** The picked machine's name, for the line that says its list could not be read. */
  machineName?: string | undefined;
}) {
  const locale = webLocale();
  const ledger = usePluginModuleRequests(machine, true);
  /**
   * What the server's plugin library lists, by plugin name, and its plugin index, by package (a
   * package of server modules alone is only there). Null until read, empty when that failed: the
   * rows wait for both, so a name is drawn once.
   */
  const [library, setLibrary] = useState<ReadonlyMap<string, PluginItem> | null>(null);
  const [index, setIndex] = useState<ReadonlyMap<string, PluginIndexEntry> | null>(null);
  /** The package a decision is running for. */
  const [busy, setBusy] = useState<string | null>(null);
  /** The enabled row whose stop waits for its confirmation. */
  const [stopping, setStopping] = useState<PluginModuleRequest | null>(null);

  useEffect(() => {
    let gone = false;
    setLibrary(null);
    setIndex(null);
    void api
      .getPluginLibrary(machine)
      .then((res) => new Map(res.groups.flatMap((g) => g.plugins).map((p) => [p.name, p])))
      .catch(() => new Map<string, PluginItem>())
      .then((read) => !gone && setLibrary(read));
    void api
      .getPluginIndex(machine)
      .then((res) => new Map(res.plugins.map((entry) => [entry.name, entry])))
      .catch(() => new Map<string, PluginIndexEntry>())
      .then((read) => !gone && setIndex(read));
    return () => {
      gone = true;
    };
  }, [machine]);

  // A machine out of reach, or too old to keep requests.
  if (ledger.value === null && ledger.error !== null) {
    return (
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertDescription>
          {S.settings.moduleRequests.unreadable(machineName ?? null, ledger.error)}
        </AlertDescription>
      </Alert>
    );
  }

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
      toast.warning(words.stillListed(title, still.map((p) => p.projectName).join(words.sep)));
    } else if (decision === "enable") toast.success(words.enabledToast(title));
    else if (row.decision === "enabled") toast.success(words.stoppedToast(title));
    else toast.success(words.declinedToast(title));
  };

  const actionsOf = (row: PluginModuleRequest) => {
    const title = titleOf(row);
    const button = (label: string, run: () => void) => (
      <Button
        key={label}
        size="sm"
        variant="outline"
        disabled={busy !== null}
        aria-label={`${label} ${title}`}
        onClick={run}
      >
        {busy === row.package && <Spinner />}
        {label}
      </Button>
    );
    if (row.systemApp === true) return null;
    if (row.decision === "enabled") return button(words.stop, () => setStopping(row));
    // A package asked for before it was on this server is installed there first.
    const enable =
      row.projectId === null ? null : row.onServer === false ? (
        // A disabled button takes no pointer: the tooltip saying why hangs on its wrapper.
        <Tooltip key="enable">
          <TooltipTrigger render={<span tabIndex={0} className="inline-flex rounded-md" />}>
            <Button size="sm" variant="outline" disabled aria-label={`${words.enable} ${title}`}>
              {words.enable}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{S.plugins.installModel.requestNotOnServer}</TooltipContent>
        </Tooltip>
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
  const loading = ledger.value === null || library === null || index === null;
  return (
    <>
      {!loading && rows.length === 0 ? (
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyDescription>{words.empty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <InsetGroup>
          <InsetGroupContent role="list" aria-label={words.title} aria-busy={loading || undefined}>
            {loading ? (
              <SettingsRowSkeleton />
            ) : (
              rows.map((row) => {
                const state = stateOf(row);
                const actions = actionsOf(row);
                return (
                  <Item key={row.package} role="listitem" size="sm">
                    <RowMedia
                      media={
                        <PluginIcon
                          plugin={{ ...displayOf(row), package: row.package }}
                          size="fill"
                        />
                      }
                    />
                    <ItemContent className="min-w-0">
                      <ItemTitle className="flex-wrap font-normal">
                        {titleOf(row)}
                        <Tooltip>
                          <TooltipTrigger render={<span className="inline-flex min-w-0" />}>
                            <Status status={state.status} className="text-xs">
                              {state.label}
                            </Status>
                          </TooltipTrigger>
                          <TooltipContent>{state.hint}</TooltipContent>
                        </Tooltip>
                      </ItemTitle>
                      <ItemDescription>{metaOf(row)}</ItemDescription>
                    </ItemContent>
                    {actions !== null && <ItemActions>{actions}</ItemActions>}
                  </Item>
                );
              })
            )}
          </InsetGroupContent>
        </InsetGroup>
      )}
      <ConfirmDialog
        open={stopping !== null}
        title={stopping === null ? "" : words.stopTitle(titleOf(stopping))}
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
        {stopping === null ? "" : words.stopBody(titleOf(stopping))}
      </ConfirmDialog>
    </>
  );
}
