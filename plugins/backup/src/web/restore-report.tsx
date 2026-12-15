/**
 * The restore's side of Settings › Server › Backup & move, read from `/api/admin/backup/restore*`:
 *
 * - The last restore (until dismissed): one line saying when and from which file; then, while the
 *   server holds schedules or messaging bots at boot, why they wait, with «Enable all» and an
 *   «Enable» per kind;
 *   then what is left to do — secrets to type in again, machines to set up again, Workspaces not
 *   found, files kept under another name, links not made again, plugins to reinstall, websites to
 *   sign in to, conversations whose last turn may be incomplete. Each is one row; a row with
 *   nothing to say is left out.
 * - The data roots a restore moved aside: one row each with its path, size, «Show in folder» in
 *   the desktop app and Delete, which asks first.
 */
import { useState } from "react";
import {
  Button,
  ConfirmModal,
  CopyButton,
  GlyphAction,
  ICONS,
  SettingRow,
  SettingsGroup,
} from "@prismshadow/penguin-ui";
import { formatDateTime } from "@prismshadow/penguin-web-plugin";
import type { AdminRestoreResponse, RestoreAsideDto, RestoreReportDto } from "../types";
import { baseName, formatSize } from "./backup-format";
import { S } from "./strings";

/** The lines of what a restore left to do, in the order the page lists them. */
export function reportTodo(report: RestoreReportDto): string[] {
  const t = S.backup.restore;
  const join = (list: readonly string[]) => list.join(S.backup.listJoin);
  const lines: string[] = [];
  if (report.missingSecrets.length > 0) lines.push(t.missingSecrets(report.missingSecrets.length));
  if (report.machines.length > 0) lines.push(t.machines(join(report.machines)));
  const missing = report.workspaces.filter((ws) => !ws.found && ws.to !== null).length;
  if (missing > 0) lines.push(t.workspacesMissing(missing));
  const inside = report.external.filter((ws) => ws.keptInside).length;
  if (inside > 0) lines.push(t.externalInside(inside));
  if (report.conflicts.length > 0) lines.push(t.conflicts(report.conflicts.length));
  if (report.links.length > 0) lines.push(t.links(report.links.length));
  if (report.plugins.reinstall) {
    if (report.plugins.done !== true) lines.push(t.pluginsPending);
    else if ((report.plugins.failed ?? []).length > 0) {
      lines.push(t.pluginsFailed(join(report.plugins.failed ?? [])));
    }
  }
  lines.push(t.websites);
  if (report.runningSessions.length > 0) {
    lines.push(t.runningSessions(report.runningSessions.length));
  }
  return lines;
}

export function RestoreReportGroup({
  state,
  busy,
  onEnable,
  onDismiss,
}: {
  state: AdminRestoreResponse;
  busy: boolean;
  onEnable: (body: { schedules?: boolean; messaging?: boolean }) => void;
  onDismiss: () => void;
}) {
  const t = S.backup.restore;
  const report = state.report;
  const held = state.held;
  const shown = report !== null && report.dismissedAt === undefined;
  const kinds = (["schedules", "messaging"] as const).filter((k) => held?.parts.includes(k));
  if (!shown && kinds.length === 0) return null;
  return (
    <SettingsGroup title={t.report}>
      {shown && (
        <SettingRow
          title={t.reportLine(formatDateTime(report.restoredAt), baseName(report.archive))}
          description={S.backup.counts(
            report.counts.projects,
            report.counts.agents,
            report.counts.sessions,
          )}
        >
          {kinds.length === 0 && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
              {t.dismiss}
            </Button>
          )}
        </SettingRow>
      )}
      {kinds.length > 0 && (
        <div className="space-y-2 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className="min-w-0 flex-1 text-sm font-medium">
              {kinds.length === 2
                ? t.pausedTitle
                : kinds[0] === "schedules"
                  ? t.pausedSchedules
                  : t.pausedMessaging}
            </span>
            <Button size="sm" variant="primary" loading={busy} onClick={() => onEnable({})}>
              {t.enableAll}
            </Button>
          </div>
          <p className="text-xs text-fg-muted">{t.pausedHint}</p>
          {kinds.length === 2 &&
            kinds.map((kind) => (
              <div key={kind} className="flex min-w-0 items-center gap-3 py-1">
                <span className="min-w-0 flex-1 text-sm">{t[kind]}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onEnable({ [kind]: true })}
                >
                  {t.enable}
                </Button>
              </div>
            ))}
        </div>
      )}
      {shown && (
        <div className="py-2">
          <p className="pb-1 text-xs font-medium text-fg-muted">{t.todo}</p>
          <ul className="space-y-1">
            {reportTodo(report).map((line) => (
              <li key={line} className="text-sm">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
    </SettingsGroup>
  );
}

export function RestoreAsideGroup({
  aside,
  reveal,
  busy,
  onReveal,
  onDelete,
}: {
  aside: readonly RestoreAsideDto[];
  reveal: boolean;
  busy: boolean;
  onReveal: (name: string) => void;
  onDelete: (name: string) => Promise<boolean>;
}) {
  const t = S.backup.restore;
  const [deleting, setDeleting] = useState<RestoreAsideDto | null>(null);
  if (aside.length === 0) return null;
  return (
    <>
      <SettingsGroup title={t.aside}>
        <p className="py-2 text-xs text-fg-subtle">{t.asideHint}</p>
        {aside.map((folder) => (
          <div key={folder.name} className="flex min-w-0 items-center gap-2 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{folder.path}</span>
            <CopyButton
              text={folder.path}
              label={S.backup.copyPath}
              size="sm"
              className="shrink-0"
            />
            <span className="w-[5rem] shrink-0 text-right text-sm tabular-nums text-fg-muted">
              {folder.bytes === null ? "" : formatSize(folder.bytes)}
            </span>
            {reveal && (
              <GlyphAction
                glyph={ICONS.folderOpen}
                label={S.backup.showInFolder}
                onClick={() => onReveal(folder.name)}
              />
            )}
            <GlyphAction
              glyph={ICONS.trash}
              label={t.deleteAside}
              onClick={() => setDeleting(folder)}
            />
          </div>
        ))}
      </SettingsGroup>
      <ConfirmModal
        open={deleting !== null}
        title={t.deleteAsideTitle}
        tone="danger"
        confirmLabel={t.deleteAside}
        cancelLabel={S.backup.cancel}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting === null) return;
          void onDelete(deleting.name).then((ok) => {
            if (ok) setDeleting(null);
          });
        }}
      >
        <p className="break-all font-mono text-xs">{deleting?.path}</p>
        <p className="mt-2 text-sm">
          {t.deleteAsideBody(deleting?.bytes == null ? "" : formatSize(deleting.bytes))}
        </p>
      </ConfirmModal>
    </>
  );
}
