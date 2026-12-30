/**
 * The workbench source, version and removal operations, shared by the workbench domain's web
 * half (its pages and the App Center) and the features that manage workbenches outside it (the
 * Agent settings' rows, the sidebar's running apps): the vocabulary both consume, so it lives
 * here, below the domains, and the half reads it through the host seam.
 */
import { Fragment, useMemo, useRef, useState } from "react";
import type {
  WorkbenchInfo,
  WorkbenchPublication,
  WorkbenchVersion,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  ConfirmModal,
  CopyButton,
  Dropdown,
  GlyphIcon,
  IconButton,
  ICONS,
  ICON_SIZE,
  Menu,
  MenuItem,
  MenuSeparator,
  Modal,
  type PaletteAction,
  type RowActionItem,
} from "@prismshadow/penguin-ui";
import * as api from "../api/endpoints";
import { downloadArchive } from "./archive-download";
import { formatDateTime } from "./format";
import { usePaletteActions } from "./palette-actions";
import { S } from "./strings";
import { toastApiError } from "./toast-api-error";

interface WorkbenchScope {
  place?: () => string;
  canManagePublications?: boolean;
  projectId: string | null;
  agentId: string;
  machineId: string | null;
}
/** What an action needs of its workbench: a settings row has the whole record, a running app's row only the id. */
type WorkbenchRef = Pick<WorkbenchInfo, "id" | "publishable"> & {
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
  { projectId, agentId, machineId, place, canManagePublications }: WorkbenchScope,
  onChanged?: () => void | Promise<void>,
) {
  const [busy, setBusy] = useState(false);
  const [sites, setSites] = useState<{ id: string; items: WorkbenchPublication[] } | null>(null);
  const [release, setRelease] = useState<
    { id: string; at: string } | { id: string; withdraw: WorkbenchPublication } | null
  >(null);
  const [published, setPublished] = useState<{ id: string; url: string } | null>(null);
  const withdraw = release && "withdraw" in release ? release.withdraw : null;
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

  function showPublications(id: string) {
    if (!projectId) return;
    void act(async () => {
      const { publications } = await api.listWorkbenchSites(projectId, agentId, id, machineId);
      setPublished(null);
      setSites({ id, items: publications });
    });
  }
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
        rows={actions(workbench, running, sourceTitle)}
      />
    );
  }

  /** Reload is absent while the workbench does not run: there is nothing to reload. */
  function actions(
    workbench: WorkbenchRef,
    running: boolean,
    sourceTitle?: string,
  ): RowActionItem[] {
    if (projectId === null) return [];
    return [
      ...(canManagePublications && running && workbench.publishable && place
        ? [
            {
              id: "publish",
              label: S.workbenches.publishSite,
              glyph: ICONS.externalLink,
              onSelect: () => setRelease({ id: workbench.id, at: place() }),
            },
          ]
        : []),
      ...(canManagePublications
        ? [
            {
              id: "publications",
              label: S.workbenches.publications,
              glyph: ICONS.history,
              onSelect: () => showPublications(workbench.id),
            },
          ]
        : []),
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
        label: S.workbenches.remove,
        glyph: ICONS.trash,
        danger: true,
        onSelect: () => setConfirm({ workbench, sourceTitle }),
      },
    ];
  }

  const modals = projectId !== null && (
    <>
      <Modal
        open={!!published || !!sites}
        title={published ? S.workbenches.siteReady : S.workbenches.publications}
        onClose={() => {
          setPublished(null);
          setSites(null);
        }}
      >
        {published && (
          <>
            <SiteLink url={published.url} />
            <p>{S.workbenches.localSite}</p>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => showPublications(published.id)}
            >
              {S.workbenches.publications}
            </Button>
          </>
        )}
        {sites?.items.length === 0 && <p>{S.workbenches.noPublications}</p>}
        {sites && (
          <ul className="grid max-h-[60vh] gap-3 overflow-auto">
            {sites.items.map((site) => (
              <li key={site.id}>
                <SiteLink url={site.url} />
                <div className="flex items-center justify-between">
                  <time className="text-xs">{formatDateTime(site.publishedAt)}</time>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setRelease({ id: sites.id, withdraw: site })}
                  >
                    {S.workbenches.withdrawSite}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <ConfirmModal
        open={!!release}
        title={withdraw ? S.workbenches.withdrawSite : S.workbenches.publishSite}
        confirmLabel={withdraw ? S.workbenches.confirmWithdraw : S.workbenches.publishSite}
        cancelLabel={S.common.cancel}
        tone={withdraw ? "danger" : "primary"}
        busy={busy}
        onClose={() => setRelease(null)}
        onConfirm={() =>
          void act(async () => {
            if (!release) return;
            const scope = [projectId, agentId, release.id, machineId] as const;
            if ("at" in release) {
              const { url } = await api.publishWorkbench(...scope, release.at);
              setPublished({ id: release.id, url });
            } else {
              await api.withdrawWorkbenchSite(...scope, release.withdraw.id);
              if (sites)
                setSites({
                  ...sites,
                  items: sites.items.filter((item) => item.id !== release.withdraw.id),
                });
            }
            setRelease(null);
          })
        }
      >
        {withdraw ? (
          <p className="break-all">
            {S.workbenches.withdrawSite}: {withdraw.url}
          </p>
        ) : (
          S.workbenches.siteHint
        )}
      </ConfirmModal>
      <Modal
        open={history !== null}
        title={S.workbenches.history}
        onClose={() => setHistory(null)}
        widthClass="sm:max-w-2xl"
      >
        {history?.versions.length === 0 && (
          <p className="text-sm text-fg-muted">{S.workbenches.noHistory}</p>
        )}
        <ul className="divide-y divide-line">
          {history?.versions.map((version, index) => (
            <li key={version.commit} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <span className="font-mono">{version.revision}</span>
              <span className="text-fg-muted">{formatDateTime(version.savedAt)}</span>
              <span className="flex-1" />
              {/* A restore records an old revision again: only its newest entry is the current one. */}
              {index === currentVersionAt(history) ? (
                <span>{S.workbenches.current}</span>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setConfirm({ workbench: history.workbench, revision: version.revision })
                  }
                >
                  {S.workbenches.restore}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Modal>
      <ConfirmModal
        open={confirm !== null}
        title={confirm?.revision ? S.workbenches.restoreTitle : S.workbenches.remove}
        confirmLabel={confirm?.revision ? S.workbenches.restore : S.workbenches.removeYes}
        cancelLabel={S.workbenches.removeNo}
        tone={confirm?.revision ? "primary" : "danger"}
        busy={busy}
        onClose={() => {
          if (!busy) setConfirm(null);
        }}
        onConfirm={() =>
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
            else await api.removeWorkbench(projectId, agentId, confirm.workbench.id, machineId);
            setConfirm(null);
            setHistory(null);
          }, true)
        }
      >
        {confirm?.revision ? (
          S.workbenches.restoreConfirm(confirm.revision)
        ) : (
          <div className="space-y-2">
            <p>{S.workbenches.removeConfirm}</p>
            <p className="break-words font-mono">
              {agentId} / {confirm?.workbench.id}
            </p>
            {confirm?.sourceTitle !== undefined && (
              <p>{S.agentPlugins.partFromPluginNote(confirm.sourceTitle)}</p>
            )}
          </div>
        )}
      </ConfirmModal>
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
  const { actions, modals, busy } = useWorkbenchActions(scope);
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
  return {
    modals,
    menu:
      scope.canManagePublications && workbench?.publishable && running ? (
        <WorkbenchRowMenu title={title} disabled={busy} rows={rows} />
      ) : null,
  };
}

function SiteLink({ url }: { url: string }) {
  return (
    <div className="flex items-center gap-2">
      <a
        className="break-all select-all underline"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {url}
      </a>
      <CopyButton text={url} label={S.workbenches.copySite} />
    </div>
  );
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
  rows,
}: {
  rows: RowActionItem[];
  /** The row's title, for the button's and the menu's accessible name. */
  title: string;
  disabled: boolean;
  /** Present while the workbench's files do not load. */
  failed?: LoadFailedActions | undefined;
}) {
  const [open, setOpen] = useState(false);
  const label = `${S.workbenches.more} ${title}`;
  /** A row closes the menu, handing focus back to its button, then acts. */
  const pick = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  return (
    <Dropdown
      open={open}
      setOpen={setOpen}
      menuClass="w-56"
      portal={{ direction: "down", align: "right" }}
      button={
        <IconButton
          size="sm"
          label={label}
          // No tooltip while the menu is open: it would sit on top of the panel.
          title={open ? "" : S.workbenches.more}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen(!open)}
        >
          <GlyphIcon d={ICONS.ellipsis} size={ICON_SIZE.iconButton} filled />
        </IconButton>
      }
    >
      <Menu label={label} density="sm" className="py-1">
        {failed !== undefined && (
          <>
            <MenuItem
              glyph={ICONS.sparkles}
              label={S.plugins.repair}
              onSelect={pick(failed.onRepair)}
            />
            <MenuItem
              glyph={ICONS.alertCircle}
              label={S.report.action}
              onSelect={pick(failed.onReport)}
            />
          </>
        )}
        {rows.map((row) => (
          <Fragment key={row.id}>
            {row.danger && <MenuSeparator />}
            <MenuItem
              glyph={row.glyph}
              label={row.label}
              danger={!!row.danger}
              onSelect={pick(row.onSelect)}
            />
          </Fragment>
        ))}
      </Menu>
    </Dropdown>
  );
}
