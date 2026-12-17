/**
 * The workbench source, version and removal operations, shared by the workbench domain's web
 * half (its pages and the App Center) and the features that manage workbenches outside it (the
 * Agent settings' rows, the sidebar's running apps): the vocabulary both consume, so it lives
 * here, below the domains, and the half reads it through the host seam.
 */
import { useMemo, useRef, useState } from "react";
import type { WorkbenchInfo, WorkbenchVersion } from "@prismshadow/penguin-server/api";
import {
  DownloadIcon,
  HistoryIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  SparklesIcon,
  CircleAlertIcon,
  Trash2Icon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
// The rows `actions()` hands to an existing menu keep the UI package's row shape (a path
// glyph): the sidebar's running-app menu draws them (library/session, main-sidebar-apps.tsx).
import { ICONS, type PaletteAction, type RowActionItem } from "@prismshadow/penguin-ui";
import * as api from "../api/endpoints";
import { downloadArchive } from "./archive-download";
import { formatDateTime } from "./format";
import { usePaletteActions } from "./palette-actions";
import { S } from "./strings";
import { toastApiError } from "./toast-api-error";

interface WorkbenchScope {
  projectId: string | null;
  agentId: string;
  machineId: string | null;
}
/** What an action needs of its workbench: a settings row has the whole record, a running app's row only the id. */
type WorkbenchRef = Pick<WorkbenchInfo, "id"> & {
  revision?: WorkbenchInfo["revision"] | undefined;
};
interface History {
  workbench: WorkbenchRef;
  versions: WorkbenchVersion[];
}
/** The row of the newest version holding the workbench's current files; -1 when none does. */
function currentVersionAt(history: History) {
  return history.versions.findIndex((version) => version.revision === history.workbench.revision);
}

/**
 * The same source, version and removal operations wherever a workbench is managed: `menu` is the
 * settings row's More button, `actions` the same operations as rows for a menu that already
 * exists (a running app's row in the sidebar), and `modals` the dialogs both open.
 */
export function useWorkbenchActions(
  { projectId, agentId, machineId }: WorkbenchScope,
  onChanged?: () => void | Promise<void>,
) {
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const [confirm, setConfirm] = useState<{
    workbench: WorkbenchRef;
    revision?: string;
    sourceTitle?: string | undefined;
  } | null>(null);
  const act = async (action: () => Promise<unknown>, changed = false) => {
    setBusy(true);
    try {
      await action();
      if (changed) await onChanged?.();
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };
  /** The shared archive download (archive-download.ts); its progress and any failure show in the download panel. */
  const exportWorkbench = async (workbench: WorkbenchRef) => {
    if (!projectId) return;
    try {
      await downloadArchive(
        api.workbenchArchiveUrl(projectId, agentId, workbench.id, machineId),
        workbench.id,
      );
    } catch (err) {
      toastApiError(err);
    }
  };

  const reload = (workbench: WorkbenchRef) => {
    if (!projectId) return;
    void act(() => api.reloadWorkbench(projectId, agentId, workbench.id, machineId), true);
  };
  /** A caller that knows only the id has the current revision read with the versions. */
  const showHistory = (workbench: WorkbenchRef) => {
    if (!projectId) return;
    void act(async () => {
      const [{ versions }, revision] = await Promise.all([
        api.getWorkbenchHistory(projectId, agentId, workbench.id, machineId),
        workbench.revision !== undefined
          ? workbench.revision
          : api
              .getWorkbench(projectId, agentId, workbench.id, machineId)
              .then((res) => res.workbenches.find((w) => w.id === workbench.id)?.revision),
      ]);
      setHistory({ workbench: { id: workbench.id, revision }, versions });
    });
  };

  function menu(
    workbench: WorkbenchInfo,
    title: string,
    running: boolean,
    sourceTitle?: string,
    failed?: LoadFailedActions,
  ) {
    if (projectId === null) return null;
    return (
      <WorkbenchRowMenu
        title={title}
        disabled={busy}
        failed={failed}
        onReload={running ? () => reload(workbench) : undefined}
        onHistory={() => showHistory(workbench)}
        onExport={() => void exportWorkbench(workbench)}
        onRemove={() => setConfirm({ workbench, sourceTitle })}
      />
    );
  }

  /** Reload is absent while the workbench does not run: there is nothing to reload. */
  function actions(workbench: WorkbenchRef, running: boolean): RowActionItem[] {
    if (projectId === null) return [];
    return [
      ...(running
        ? [
            {
              id: "reload",
              label: S.workbenches.reload,
              glyph: ICONS.refresh,
              onSelect: () => reload(workbench),
            },
          ]
        : []),
      {
        id: "history",
        label: S.workbenches.historyAction,
        glyph: ICONS.history,
        onSelect: () => showHistory(workbench),
      },
      {
        id: "export",
        label: S.workbenches.exportWorkbench,
        glyph: ICONS.download,
        onSelect: () => void exportWorkbench(workbench),
      },
      {
        id: "remove",
        label: S.workbenches.removeWorkbench,
        glyph: ICONS.trash,
        danger: true,
        onSelect: () => setConfirm({ workbench }),
      },
    ];
  }

  const modals = projectId !== null && (
    <>
      <Dialog
        open={history !== null}
        onOpenChange={(open) => {
          if (!open) setHistory(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{S.workbenches.history}</DialogTitle>
          </DialogHeader>
          {history?.versions.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{S.workbenches.noHistory}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ItemGroup>
              {history?.versions.map((version, index) => (
                <Item key={version.commit} size="sm">
                  <ItemContent>
                    <ItemTitle className="font-mono">{version.revision}</ItemTitle>
                    <ItemDescription>{formatDateTime(version.savedAt)}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    {/* A restore records an old revision again: only its newest entry is the current one. */}
                    {index === currentVersionAt(history) ? (
                      <Badge variant="secondary">{S.workbenches.current}</Badge>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          setConfirm({ workbench: history.workbench, revision: version.revision })
                        }
                      >
                        {S.workbenches.restore}
                      </Button>
                    )}
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.revision ? S.workbenches.restoreTitle : S.workbenches.remove}
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="flex flex-col gap-2">
              {confirm?.revision ? (
                <p>{S.workbenches.restoreConfirm(confirm.revision)}</p>
              ) : (
                <>
                  <p>{S.workbenches.removeConfirm}</p>
                  <p className="font-mono break-words text-foreground">
                    {agentId} / {confirm?.workbench.id}
                  </p>
                  {confirm?.sourceTitle !== undefined && (
                    <p>{S.agentPlugins.partFromPluginNote(confirm.sourceTitle)}</p>
                  )}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.workbenches.removeNo}</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm?.revision ? "default" : "destructive"}
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  if (!confirm) return;
                  if (confirm.revision)
                    await api.rollbackWorkbench(
                      projectId,
                      agentId,
                      confirm.workbench.id,
                      confirm.revision,
                      machineId,
                    );
                  else
                    await api.removeWorkbench(projectId, agentId, confirm.workbench.id, machineId);
                  setConfirm(null);
                  setHistory(null);
                }, true)
              }
            >
              {busy && <Spinner />}
              {confirm?.revision ? S.workbenches.restore : S.workbenches.removeYes}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return { menu, actions, reload, busy, modals };
}

/**
 * A full page has no sidebar row to carry the app's menu, so the command palette offers reload,
 * version history and the download while the page is shown. Returns the dialogs they open.
 */
export function useWorkbenchPaletteActions(
  scope: WorkbenchScope,
  workbench: WorkbenchInfo | null,
  title: string,
  running: boolean,
) {
  const { actions, modals } = useWorkbenchActions(scope);
  // Removal stays with the Agent's settings: the palette lists no destructive command.
  const rows = (workbench === null ? [] : actions(workbench, running)).filter(
    (action) => action.danger !== true,
  );
  /** The handlers close over this render's state, so the palette runs the newest ones. */
  const latest = useRef(rows);
  latest.current = rows;
  const listed = rows.map((row) => `${row.id}\n${row.label}`).join("\n");
  const palette = useMemo<PaletteAction[]>(
    () =>
      latest.current.map(({ id, label }) => ({
        id: `workbench-${id}`,
        label: S.workbenches.paletteAction(title, label),
        keywords: ["app", "workbench", id],
        run: () => latest.current.find((row) => row.id === id)?.onSelect(),
      })),
    [listed, title],
  );
  usePaletteActions(palette);
  return modals;
}

/**
 * What a row offers while the workbench's files do not load, beside Reload: "Fix with AI" hands
 * the error to the default Agent, and the report entry opens the error's report — the row's line
 * is too short to carry 「[报告问题]」 after the error, so the menu does.
 */
export interface LoadFailedActions {
  onRepair: () => void;
  onReport: () => void;
}

function WorkbenchRowMenu({
  title,
  disabled,
  failed,
  onReload,
  onHistory,
  onExport,
  onRemove,
}: {
  /** The row's title, for the button's and the menu's accessible name. */
  title: string;
  disabled: boolean;
  /** Present while the workbench's files do not load. */
  failed?: LoadFailedActions | undefined;
  /** Absent while the workbench does not run: there is nothing to reload. */
  onReload?: (() => void) | undefined;
  onHistory: () => void;
  onExport: () => void;
  /** Asks first: the tab's remove confirmation. */
  onRemove: () => void;
}) {
  const label = `${S.workbenches.more} ${title}`;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} />
              }
            />
          }
        >
          <MoreHorizontalIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent>{S.workbenches.more}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56" aria-label={label}>
        {onReload !== undefined && (
          <DropdownMenuItem onClick={onReload}>
            <RefreshCwIcon aria-hidden />
            <span>{S.workbenches.reload}</span>
          </DropdownMenuItem>
        )}
        {failed !== undefined && (
          <>
            <DropdownMenuItem onClick={failed.onRepair}>
              <SparklesIcon aria-hidden />
              <span>{S.plugins.repair}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={failed.onReport}>
              <CircleAlertIcon aria-hidden />
              <span>{S.report.action}</span>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onClick={onHistory}>
          <HistoryIcon aria-hidden />
          <span>{S.workbenches.historyAction}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onExport}>
          <DownloadIcon aria-hidden />
          <span>{S.workbenches.exportWorkbench}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <Trash2Icon aria-hidden />
          <span>{S.workbenches.remove}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
