/** Choosing several packages of the market and downloading them together, an administrator's. */
import { useState } from "react";
import { DownloadIcon } from "lucide-react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  localizedText,
  notifyPluginsChanged,
  useLocale,
  type FailedPluginDownload,
} from "@prismshadow/penguin-web/internal";
import { batchItemKey, type BatchPluginItem } from "./batch-items";
import { PluginBatchInstallModal } from "./plugin-batch-install";
import type { PluginRow } from "./plugin-groups";
import { rowElsewhere } from "./plugin-marks";

/** A server package not here yet, and not one of the build's. */
const downloadable = (row: PluginRow): boolean =>
  row.module !== undefined &&
  !row.module.shipped &&
  row.module.state === "none" &&
  row.library === undefined &&
  rowElsewhere(row) === undefined;

export function useBatchDownload({
  projectId,
  visit,
  isCurrentVisit,
  selfId,
  rows,
  machineOf,
  nameOf,
  held,
  onOpenPlugin,
  onInstalled,
  onOpenSources,
  onConfigureWithAi,
  onImportFile,
}: {
  projectId: string | null;
  /** Changes with each visit of a Project: an old download reports to its own alone. */
  visit: unknown;
  isCurrentVisit: () => boolean;
  selfId: string | undefined;
  rows: readonly PluginRow[];
  /** The machine a row's package goes to. */
  machineOf: (row: PluginRow) => string | undefined;
  nameOf: (machineId: string) => string;
  /** Another install is running. */
  held: boolean;
  onOpenPlugin: (row: PluginRow) => void;
  /** This server's list after an install; `here`: the package landed on this server. */
  onInstalled: (next: InstalledPluginsResponse, here: boolean) => void;
  onOpenSources: (machineId: string | null) => void;
  /** True once its chat is open. */
  onConfigureWithAi: (failed: readonly FailedPluginDownload[]) => Promise<boolean>;
  onImportFile: () => void;
}) {
  const words = S.plugins.installModel;
  const { locale } = useLocale();
  const [on, setOn] = useState(false);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [job, setJob] = useState<{
    projectId: string;
    visit: unknown;
    items: BatchPluginItem[];
  } | null>(null);
  const [running, setRunning] = useState(false);

  const keyOf = (row: PluginRow): string | null => {
    const machineId = downloadable(row) ? machineOf(row) : undefined;
    return machineId === undefined
      ? null
      : batchItemKey({ machineId, specifier: row.module!.specifier });
  };
  const isPicked = (row: PluginRow) => {
    const key = keyOf(row);
    return key !== null && picked.includes(key);
  };
  const leave = () => {
    setOn(false);
    setPicked([]);
  };

  const itemOf = (row: PluginRow): BatchPluginItem => {
    const { specifier, entry } = row.module!;
    const machineId = machineOf(row)!;
    const had = entry?.localInstall?.updateAvailable ? entry.localInstall.version : undefined;
    return {
      specifier,
      title: (entry && localizedText(locale, entry.title ?? row.name, entry.titleZh)) || row.name,
      version: entry?.version,
      machineId,
      machineLabel: machineId === selfId ? words.thisServer : nameOf(machineId),
      reasons: [
        ...(had !== undefined && entry?.version !== undefined
          ? [{ kind: "update" as const, from: had, to: entry.version }]
          : []),
        { kind: "requester", label: words.batch.reasonManual },
      ],
      onOpenPlugin: () => onOpenPlugin(row),
    };
  };

  /** The line over the list while packages are chosen; `visible` is what the list shows. */
  const bar = (visible: readonly PluginRow[]) => {
    const all = visible.map(keyOf).filter((key) => key !== null);
    const chosen = rows.filter(isPicked);
    return (
      <Item variant="muted" data-testid="batch-download-bar">
        <ItemMedia variant="icon">
          <DownloadIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{words.batch.selectedCount(chosen.length)}</ItemTitle>
        </ItemContent>
        <ItemActions className="flex-wrap">
          {all.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              data-testid="batch-select-all"
              onClick={() => setPicked(all)}
            >
              {words.batch.selectAllDownloadable(all.length)}
            </Button>
          )}
          {chosen.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
              {words.batch.clearSelection}
            </Button>
          )}
          <Button
            size="sm"
            disabled={chosen.length === 0 || held || running}
            data-testid="batch-download-open"
            onClick={() => {
              if (projectId !== null) setJob({ projectId, visit, items: chosen.map(itemOf) });
            }}
          >
            {words.batch.downloadSelected(chosen.length)}
          </Button>
          <Button size="sm" variant="ghost" onClick={leave}>
            {words.batch.exitSelectMode}
          </Button>
        </ItemActions>
      </Item>
    );
  };

  const panel = job !== null && (
    <PluginBatchInstallModal
      open
      impactNote={S.plugins.applyConfirmWarning(true)}
      items={job.items}
      onRunningChange={setRunning}
      runInstall={async (item, { onProgress, onStage, onRun, signal }) => {
        const next = await api.installPluginStream(
          job.projectId,
          item.version ? `${item.specifier}@${item.version}` : item.specifier,
          item.machineId!,
          onProgress,
          onStage,
          undefined,
          {
            run: api.newInstallRun(),
            ...(onRun !== undefined ? { onRun } : {}),
            ...(signal !== undefined ? { signal } : {}),
          },
        );
        notifyPluginsChanged(job.projectId);
        const here = item.machineId === selfId;
        if (isCurrentVisit() && job.projectId === projectId) onInstalled(next, here);
        if (!here) return { queued: true };
        const loadError = next.plugins.find((p) => p.specifier === item.specifier)?.error;
        return { loadError, loading: next.loading === true };
      }}
      onOpenSources={(failed) => {
        const machineId = failed.find((f) => f.machineId !== undefined)?.machineId;
        setJob(null);
        onOpenSources(machineId !== undefined && machineId !== selfId ? machineId : null);
      }}
      onConfigureWithAi={(failed) =>
        void onConfigureWithAi(failed).then((opened) => {
          if (opened) setJob(null);
        })
      }
      onImportFile={() => {
        setJob(null);
        onImportFile();
      }}
      onComplete={({ failed }) => {
        if (job.visit !== visit || !isCurrentVisit()) return;
        // What failed stays chosen, to be tried again.
        if (failed.length === 0) leave();
        else setPicked((was) => was.filter((key) => failed.some((f) => batchItemKey(f) === key)));
      }}
      onClose={() => setJob(null)}
    />
  );

  return {
    on,
    toggle: () => (on ? leave() : setOn(true)),
    available: rows.some((row) => keyOf(row) !== null),
    /** What a row's button does while packages are chosen; nothing for one that can't be. */
    choiceOf: (row: PluginRow) => {
      const key = on ? keyOf(row) : null;
      if (key === null) return {};
      return {
        batchMode: true,
        batchSelected: picked.includes(key),
        onToggleBatchSelect: () =>
          setPicked((was) => (was.includes(key) ? was.filter((k) => k !== key) : [...was, key])),
      };
    },
    bar,
    panel,
    /** Another Project: the choice is over. A download that runs keeps its panel. */
    reset: () => {
      leave();
      setJob((now) => (running || now?.visit === visit ? now : null));
    },
  };
}
