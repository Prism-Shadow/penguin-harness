/**
 * Settings › Server › Backup & move. Ruled sections, top to bottom:
 *
 * - Backup: one sentence and «Back up now» (the dialog, backup-dialog.tsx). While a backup runs,
 *   its progress line sits under it, on every admin's page; after one, the file it wrote, with
 *   «Show in folder» in the desktop app and a download link in a browser — or why it did not
 *   finish.
 * - Automatic backups (schedule-section.tsx): their form, the last and next run, the last failure.
 * - The last restore (restore-report.tsx), while it has something to say.
 * - Restore from a backup: one sentence and «Restore from a backup…», which opens the steps in the
 *   desktop app (restore-layer.tsx); a browser shows the command that restores on the server's
 *   computer instead.
 * - The data roots a restore moved aside (restore-report.tsx).
 *
 * The state and its events live in backup-state.ts; this renders it.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand/react";
import { Button, CopyButton, SettingRow, SettingsGroup, Waiting } from "@prismshadow/penguin-ui";
import { subscribeUserEvents, toastApiError } from "@prismshadow/penguin-web-plugin";
import { BackupDialog, BackupProgress } from "./backup-dialog";
import { baseName } from "./backup-format";
import {
  createBackupPageStore,
  isBackupJobEvent,
  isBackupScheduleEvent,
  type BackupPageStore,
} from "./backup-state";
import * as api from "./api";
import { restoreBridge } from "./restore-bridge";
import { openRestore, restoreOpener } from "./restore-opener";
import { RestoreAsideGroup, RestoreReportGroup } from "./restore-report";
import { ScheduleSection } from "./schedule-section";
import { S } from "./strings";

/** The command that restores on the server's computer, for a browser. */
export const RESTORE_COMMAND = "penguin backup restore <backup-file>";

export function BackupSection() {
  const [store] = useState<BackupPageStore>(() =>
    createBackupPageStore((reason, err) =>
      toastApiError(err, { text: S.backup.actionFailed(reason) }),
    ),
  );
  const state = useStore(store);
  const [dialog, setDialog] = useState(false);
  const [bridge] = useState(restoreBridge);
  const restoring = useStore(restoreOpener, (s) => s.open);

  useEffect(() => {
    const off = subscribeUserEvents((ev) => {
      if (isBackupJobEvent(ev)) store.getState().applyJob(ev.job);
      else if (isBackupScheduleEvent(ev)) store.getState().applySchedule(ev.status);
    });
    void store.getState().load();
    return off;
  }, [store]);

  const status = state.status;
  if (status === null) {
    return state.loadError !== null ? (
      <p role="alert" className="text-sm text-fg-muted">
        {S.backup.loadFailed(state.loadError)}
      </p>
    ) : (
      <Waiting rows={4} />
    );
  }
  const job = status.job;
  const running = job?.state === "running";

  return (
    <div className="space-y-6">
      <SettingsGroup title={S.backup.section}>
        <SettingRow title={S.backup.sectionHint}>
          <Button size="sm" variant="primary" onClick={() => setDialog(true)}>
            {running ? S.backup.running : S.backup.backUpNow}
          </Button>
        </SettingRow>
        {running && job !== null && (
          <div className="py-3">
            <BackupProgress job={job} size="xs" />
          </div>
        )}
        {!running && job?.state === "done" && job.file !== undefined && (
          <div className="flex min-w-0 items-center gap-2 py-3">
            <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">
              {S.backup.lastDone(job.file)}
            </span>
            <CopyButton text={job.file} label={S.backup.copyPath} size="sm" className="shrink-0" />
            {state.canReveal ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void store.getState().reveal({ target: "backup" })}
              >
                {S.backup.showInFolder}
              </Button>
            ) : (
              <a
                className="shrink-0 text-xs text-link underline-offset-2 hover:underline"
                href={api.backupDownloadUrl()}
                download={baseName(job.file)}
              >
                {S.backup.download}
              </a>
            )}
          </div>
        )}
        {!running && job?.state === "failed" && (
          <p className="py-3 text-xs text-fg-muted">
            {S.backup.lastFailed(job.error?.message ?? "")}
          </p>
        )}
      </SettingsGroup>

      <ScheduleSection store={store} />

      {state.restore !== null && (
        <RestoreReportGroup
          state={state.restore}
          busy={state.restoreBusy}
          onEnable={(body) => void store.getState().enable(body)}
          onDismiss={() => void store.getState().dismissReport()}
        />
      )}

      <SettingsGroup title={S.backup.restore.section}>
        <SettingRow title={S.backup.restore.hint}>
          {bridge !== null && (
            <Button size="sm" variant="secondary" disabled={restoring} onClick={openRestore}>
              {S.backup.restore.action}
            </Button>
          )}
        </SettingRow>
        {bridge === null && (
          <div className="space-y-2 py-3">
            <p className="text-xs text-fg-muted">{S.backup.restore.browserHint}</p>
            <div className="flex min-w-0 items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-sm bg-surface-muted px-2 py-1 font-mono text-xs">
                {RESTORE_COMMAND}
              </code>
              <CopyButton
                text={RESTORE_COMMAND}
                label={S.backup.copyCommand}
                size="sm"
                className="shrink-0"
              />
            </div>
          </div>
        )}
      </SettingsGroup>

      {state.restore !== null && (
        <RestoreAsideGroup
          aside={state.restore.aside}
          reveal={state.canReveal}
          busy={state.restoreBusy}
          onReveal={(name) => void store.getState().reveal({ target: "aside", name })}
          onDelete={(name) => store.getState().deleteAside(name)}
        />
      )}

      {dialog && <BackupDialog store={store} onClose={() => setDialog(false)} />}
    </div>
  );
}
