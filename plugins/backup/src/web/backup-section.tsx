/**
 * Settings › Server › Backup & move: one ruled group of five rows — Everything, Projects, the
 * plugin list, Agents, Conversations — each its title, one line of what it holds, and two
 * buttons:
 *
 * - Back up, the part's backup through the app's one downloader (backup-downloads.ts), listed in
 *   its download panel like every export. The row follows that download in place, on one line
 *   under it: packing (and the row's Back up disabled), then the file's name and size once the
 *   file is really there — with Show in folder in the desktop app — or why it failed, with Retry.
 * - Restore…, the file picker, then the restore dialog (restore-dialog.tsx). When it closes, the
 *   row shows the result line under it: what was restored and skipped, and what is left to do.
 *
 * The restore's state lives in backup-state.ts; this renders it.
 */
import { useState, type ChangeEvent, type ReactNode } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  HiddenFileInput,
  SettingRow,
  SettingsGroup,
  buttonClass,
} from "@prismshadow/penguin-ui";
import {
  formatBytes,
  retryDownload,
  revealDownload,
  toneInk,
  useDownload,
  type DownloadView,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import type { BackupScope } from "../types";
import { BACKUP_PARTS } from "../types";
import { backUp, backupDownloads } from "./backup-downloads";
import {
  createBackupPageStore,
  type BackupPageStore,
  type RestoreOutcomeLine,
} from "./backup-state";
import { RestoreDialog } from "./restore-dialog";
import { S } from "./strings";

const ROWS: readonly BackupScope[] = ["all", ...BACKUP_PARTS];

export function BackupSection({ openPage }: SettingsPageProps) {
  const [store] = useState<BackupPageStore>(() => createBackupPageStore());
  const state = useStore(store);
  const started = useStore(backupDownloads);
  const busy = state.run !== null;

  return (
    <div className="space-y-6">
      <SettingsGroup>
        {ROWS.map((scope) => (
          <BackupRow
            key={scope}
            scope={scope}
            download={started[scope] ?? null}
            restoring={busy}
            onPick={(file) => void store.getState().open(scope, file)}
          >
            {state.results[scope] !== undefined && (
              <ResultLine line={state.results[scope]} openPage={openPage} />
            )}
          </BackupRow>
        ))}
      </SettingsGroup>
      {state.run !== null && <RestoreDialog store={store} />}
    </div>
  );
}

/** One part's row: its two buttons, then its backup's line and its restore's result. */
function BackupRow({
  scope,
  download,
  restoring,
  onPick,
  children,
}: {
  scope: BackupScope;
  /** The download the row's last Back up started; null before any. */
  download: string | null;
  restoring: boolean;
  onPick: (file: File) => void;
  children: ReactNode;
}) {
  const view = useDownload(download);
  const packing = view !== null && (view.state === "waiting" || view.state === "running");
  return (
    <div data-backup-row={scope}>
      <SettingRow title={S.backup.rows[scope].title} description={S.backup.rows[scope].hint}>
        <Button variant="secondary" size="sm" disabled={packing} onClick={() => void backUp(scope)}>
          {S.backup.backUp}
        </Button>
        <RestorePicker disabled={restoring} onPick={onPick} />
      </SettingRow>
      {download !== null && view !== null && <BackupLine id={download} view={view} />}
      {children}
    </div>
  );
}

/**
 * Where the row's backup stands, from the download list: packing with the bytes written so far,
 * done with the landed file's name and size, or failed with the reason and Retry. A cancelled or
 * interrupted download (the panel's own doing) says nothing here.
 */
function BackupLine({ id, view }: { id: string; view: DownloadView }) {
  const b = S.backup.backupLine;
  switch (view.state) {
    case "waiting":
    case "running":
      return (
        <p role="status" className="pb-3 text-xs text-fg-muted">
          {b.packing(view.received > 0 ? formatBytes(view.received) : null)}
        </p>
      );
    case "done":
      return (
        <p role="status" className="pb-3 text-xs break-words text-fg-muted">
          {b.done(view.name, formatBytes(view.total ?? view.received))}
          {view.revealable && (
            <>
              {" "}
              <Button variant="link" size="sm" onClick={() => revealDownload(id)}>
                {b.showInFolder}
              </Button>
            </>
          )}
        </p>
      );
    case "failed":
      return (
        <p role="status" className={`pb-3 text-xs ${toneInk.danger}`}>
          {b.failed(view.failure ?? "")}{" "}
          <Button variant="link" size="sm" onClick={() => void retryDownload(id)}>
            {b.retry}
          </Button>
        </p>
      );
    default:
      return null;
  }
}

/** «Restore…»: a button that opens the file picker. */
function RestorePicker({ disabled, onPick }: { disabled: boolean; onPick: (file: File) => void }) {
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file picked twice in a row must open the dialog again.
    event.target.value = "";
    if (file !== undefined) onPick(file);
  };
  return (
    <label
      className={`${buttonClass("secondary", "sm")} relative ${disabled ? "pointer-events-none opacity-60" : "cursor-pointer"}`}
      aria-disabled={disabled}
    >
      {S.backup.restore}
      <HiddenFileInput accept=".gz,.tgz,application/gzip" disabled={disabled} onChange={onChange} />
    </label>
  );
}

/** What a restore did, under its row: counts, what is left to do, and what failed. */
function ResultLine({
  line,
  openPage,
}: {
  line: RestoreOutcomeLine;
  openPage: (key: string) => void;
}) {
  const { result } = line;
  const r = S.backup.result;
  const counts = (
    [
      ["projects", result.added.projects],
      ["plugins", result.added.plugins],
      ["agents", result.added.agents],
      ["sessions", result.added.sessions],
    ] as const
  )
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => r.count(kind, n))
    .join(r.joiner);
  const skipped = result.skipped.length + result.sessionsPresent;
  const todo = result.todo.map((item) => {
    switch (item.kind) {
      case "api_keys":
        return r.todoKeys(line.projectName(item.projectId), item.keys.join(r.joiner));
      case "default_workspace":
        return r.todoWorkspace(line.projectName(item.projectId));
      case "vault":
        return r.todoVault(line.agentName(item.projectId, item.agentId), item.keys.join(r.joiner));
      case "schedules_off":
        return r.todoSchedules(line.agentName(item.projectId, item.agentId), item.count);
    }
  });
  return (
    <div role="status" className="space-y-1 pb-3 text-xs text-fg-muted">
      <p className="text-fg">{r.restored(counts, skipped)}</p>
      {result.replaced.projects + result.replaced.agents > 0 && (
        <p>{r.replaced(result.replaced.projects, result.replaced.agents)}</p>
      )}
      {/* The app's Project and Agent lists are read when the app opens and on its own changes;
          what a restore adds reaches them on the next load. */}
      {result.added.projects +
        result.added.agents +
        result.replaced.projects +
        result.replaced.agents >
        0 && (
        <p>
          {r.reloadHint}{" "}
          <Button variant="link" size="sm" onClick={() => window.location.reload()}>
            {r.reload}
          </Button>
        </p>
      )}
      {todo.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {result.added.sessions > 0 && (
        <p>
          {r.archived}{" "}
          <Button variant="link" size="sm" onClick={() => openPage("archived")}>
            {r.openArchived}
          </Button>
        </p>
      )}
      {result.failures.map((f) => (
        <p key={`${f.part}/${f.name}/${f.message}`} className={toneInk.danger}>
          {r.failed(f.name, f.message)}
        </p>
      ))}
      {result.stopped && <p>{r.stopped}</p>}
    </div>
  );
}
