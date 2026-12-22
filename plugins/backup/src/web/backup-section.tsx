/**
 * Settings › Server › Backup & move: one run of five setting rows (a kit FieldGroup, drawn like
 * the other Settings pages' rows) — Everything, Projects, the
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
import { useState, type ReactNode } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  FileUpload,
  FileUploadTrigger,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  BotIcon,
  DatabaseBackupIcon,
  FolderIcon,
  MessageSquareTextIcon,
  PuzzleIcon,
} from "kubai-icons-react/line";
import {
  formatBytes,
  retryDownload,
  revealDownload,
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

/** Each row's line drawing, in the row's soft tile. */
const ROW_ICONS: Record<BackupScope, KubaiIconComponent> = {
  all: DatabaseBackupIcon,
  projects: FolderIcon,
  plugins: PuzzleIcon,
  "agent-state": BotIcon,
  traces: MessageSquareTextIcon,
};

/** A Settings row's icon: a Kubai line drawing at the nav icons' 18/16 scale and stroke. */
function RowIcon({ icon: Icon }: { icon: KubaiIconComponent }) {
  return (
    <Icon
      aria-hidden
      size={18}
      strokeWidth={1.75 / (18 / 16)}
      style={{ margin: -1 }}
      trigger="none"
    />
  );
}

export function BackupSection({ openPage }: Pick<SettingsPageProps, "openPage">) {
  const [store] = useState<BackupPageStore>(() => createBackupPageStore());
  const state = useStore(store);
  const started = useStore(backupDownloads);
  const busy = state.run !== null;

  return (
    <>
      {/* One section, a row per part; what any backup holds and leaves out is the card's note. */}
      <InsetGroup>
        <InsetGroupLabel>{S.backup.partsTitle}</InsetGroupLabel>
        <InsetGroupContent>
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
        </InsetGroupContent>
        <InsetGroupFootnote>{S.backup.info}</InsetGroupFootnote>
      </InsetGroup>
      {state.run !== null && <RestoreDialog store={store} />}
    </>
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
    // The row as the Settings pages draw a setting: its icon, its title and line, its two
    // buttons at the end edge (under them on a narrow page), and its lines under the title.
    <Item data-backup-row={scope} data-settings-anchor={`backup-${scope}`} size="sm">
      <ItemMedia variant="icon">
        <RowIcon icon={ROW_ICONS[scope]} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="font-normal">{S.backup.rows[scope].title}</ItemTitle>
        <ItemDescription>{S.backup.rows[scope].hint}</ItemDescription>
        {download !== null && view !== null && <BackupLine id={download} view={view} />}
        {children}
      </ItemContent>
      <ItemActions>
        <Button size="sm" variant="outline" disabled={packing} onClick={() => void backUp(scope)}>
          {S.backup.backUp}
        </Button>
        <RestorePicker disabled={restoring} onPick={onPick} />
      </ItemActions>
    </Item>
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
        <p role="status" className="text-xs text-muted-foreground">
          {b.packing(view.received > 0 ? formatBytes(view.received) : null)}
        </p>
      );
    case "done":
      return (
        <p role="status" className="text-xs break-words text-muted-foreground">
          {b.done(view.name, formatBytes(view.total ?? view.received))}
          {view.revealable && (
            <>
              {" "}
              <Button
                variant="link"
                size="xs"
                className="h-auto p-0"
                onClick={() => revealDownload(id)}
              >
                {b.showInFolder}
              </Button>
            </>
          )}
        </p>
      );
    case "failed":
      return (
        <p role="status" className="text-xs text-destructive">
          {b.failed(view.failure ?? "")}{" "}
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0"
            onClick={() => void retryDownload(id)}
          >
            {b.retry}
          </Button>
        </p>
      );
    default:
      return null;
  }
}

/** «Restore…»: a button that opens the file picker (or takes a backup dropped on it). */
function RestorePicker({ disabled, onPick }: { disabled: boolean; onPick: (file: File) => void }) {
  return (
    <FileUpload
      accept=".gz,.tgz,application/gzip"
      disabled={disabled}
      // Always empty: every pick, the same file twice in a row included, opens the dialog.
      value={NO_FILES}
      onValueChange={(files) => {
        const file = files[0];
        if (file !== undefined) onPick(file);
      }}
    >
      <FileUploadTrigger render={<Button size="sm" variant="outline" />}>
        {S.backup.restore}
      </FileUploadTrigger>
    </FileUpload>
  );
}

const NO_FILES: File[] = [];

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
    <div role="status" className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p className="text-foreground">{r.restored(counts, skipped)}</p>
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
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0"
            onClick={() => window.location.reload()}
          >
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
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0"
            onClick={() => openPage("archived")}
          >
            {r.openArchived}
          </Button>
        </p>
      )}
      {result.failures.map((f) => (
        <p key={`${f.part}/${f.name}/${f.message}`} className="text-destructive">
          {r.failed(f.name, f.message)}
        </p>
      ))}
      {result.stopped && <p>{r.stopped}</p>}
    </div>
  );
}
