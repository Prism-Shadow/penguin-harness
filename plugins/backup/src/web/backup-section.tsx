/**
 * Settings › Storage & backup, the backup plugin's part, for an administrator: one card.
 *
 * - Four rows, a part each (the Projects, the plugin list, the Agents, the conversations), all
 *   ticked to begin with: a tick says that part goes into the backup. The choice is kept while the
 *   reader is on another page.
 * - Under them what no backup holds, then Restore from a file… and the one button that backs up,
 *   which says how much of it: everything, or how many parts. With nothing ticked it waits.
 * - The backup runs through the app's one downloader (backup-downloads.ts), listed in its download
 *   panel like every export. The card follows that download on one line: packing (and the button
 *   waits), then the file's name and size once the file is really there, with Show in folder in the
 *   desktop app, or why it failed, with Retry.
 * - A restore opens the file picker, then the restore dialog (restore-dialog.tsx), which takes any
 *   backup and asks which of its parts to restore. When it closes, the card says what was restored
 *   and skipped, and what is left to do.
 *
 * The restore's state lives in backup-state.ts; this renders it.
 */
import { useId, useState, type ReactNode } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  Checkbox,
  FileUpload,
  FileUploadTrigger,
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import { BotIcon, FolderIcon, MessageSquareTextIcon, PuzzleIcon } from "kubai-icons-react/line";
import {
  formatBytes,
  retryDownload,
  revealDownload,
  useDownload,
  type DownloadView,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import type { BackupPart } from "../types";
import { BACKUP_PARTS } from "../types";
import { backUp, backupDownload } from "./backup-downloads";
import {
  createBackupPageStore,
  type BackupPageStore,
  type RestoreOutcomeLine,
} from "./backup-state";
import { RestoreDialog } from "./restore-dialog";
import { S } from "./strings";

/** Each part's line drawing. */
const PART_ICONS: Record<BackupPart, KubaiIconComponent> = {
  projects: FolderIcon,
  plugins: PuzzleIcon,
  "agent-state": BotIcon,
  traces: MessageSquareTextIcon,
};

/** The name the choice of parts is kept under. */
const CHOICE = "parts";

export function BackupSection({ openPage, kept }: Pick<SettingsPageProps, "openPage" | "kept">) {
  const [store] = useState<BackupPageStore>(() => createBackupPageStore());
  const state = useStore(store);
  const download = useStore(backupDownload, (s) => s.id);
  const view = useDownload(download);
  const packing = view !== null && (view.state === "waiting" || view.state === "running");
  const [parts, setParts] = useState<readonly BackupPart[]>(
    () => (kept.get(CHOICE) as readonly BackupPart[] | undefined) ?? BACKUP_PARTS,
  );
  const tick = (part: BackupPart, on: boolean) => {
    const next = BACKUP_PARTS.filter((p) => (p === part ? on : parts.includes(p)));
    kept.set(CHOICE, next);
    setParts(next);
  };

  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{S.backup.title}</InsetGroupLabel>
        <InsetGroupDescription>{S.backup.scope}</InsetGroupDescription>
        <InsetGroupContent>
          {BACKUP_PARTS.map((part) => (
            <PartRow
              key={part}
              part={part}
              checked={parts.includes(part)}
              onChange={(on) => tick(part, on)}
            />
          ))}
          <div
            data-settings-anchor="backup-restore"
            className="flex scroll-mt-6 flex-wrap items-center justify-end gap-x-4 gap-y-3 px-4 py-3"
          >
            <p className="min-w-0 flex-[1_1_16rem] text-xs text-balance text-muted-foreground">
              {S.backup.notIn}
            </p>
            <div className="flex flex-wrap gap-2 @max-md:w-full">
              <RestorePicker
                disabled={state.run !== null}
                onPick={(file) => void store.getState().open(file)}
              />
              <Button
                size="sm"
                disabled={packing || parts.length === 0}
                onClick={() => void backUp(parts)}
              >
                {/* As wide as its widest words, so ticking a row moves nothing. */}
                <span className="grid justify-items-center *:[grid-area:1/1]">
                  {[S.backup.backUpAll, S.backup.backUpSome(BACKUP_PARTS.length)].map((words) => (
                    <span key={words} aria-hidden className="invisible">
                      {words}
                    </span>
                  ))}
                  <span>
                    {parts.length === BACKUP_PARTS.length
                      ? S.backup.backUpAll
                      : S.backup.backUpSome(parts.length)}
                  </span>
                </span>
              </Button>
            </div>
          </div>
          {((download !== null && view !== null && saysSomething(view)) ||
            state.result !== null) && (
            <div className="flex flex-col gap-2 px-4 py-3">
              {download !== null && view !== null && <BackupLine id={download} view={view} />}
              {state.result !== null && <ResultLine line={state.result} openPage={openPage} />}
            </div>
          )}
        </InsetGroupContent>
        <InsetGroupFootnote>{S.backup.keepSafe}</InsetGroupFootnote>
      </InsetGroup>
      {state.run !== null && <RestoreDialog store={store} />}
    </>
  );
}

/**
 * A part of the backup as a row: its drawing, its name, what it holds, and its tick at the end. The
 * row is the box's label, so a press anywhere on it ticks it.
 */
function PartRow({
  part,
  checked,
  onChange,
}: {
  part: BackupPart;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  const Icon = PART_ICONS[part];
  const { title, hint } = S.backup.rows[part];
  return (
    <Item
      size="sm"
      render={<label />}
      data-settings-anchor={`backup-${part}`}
      className="scroll-mt-6 flex-nowrap"
    >
      <ItemMedia variant="icon">
        <Icon
          aria-hidden
          size={18}
          strokeWidth={1.75 / (18 / 16)}
          style={{ margin: -1 }}
          trigger="none"
        />
      </ItemMedia>
      <ItemContent>
        <ItemTitle id={`${id}-title`} className="font-normal">
          {title}
        </ItemTitle>
        <ItemDescription id={`${id}-hint`}>{hint}</ItemDescription>
      </ItemContent>
      <Checkbox
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={(on) => onChange(on === true)}
      />
    </Item>
  );
}

/** A cancelled or interrupted download (the panel's own doing) says nothing here. */
const saysSomething = (view: DownloadView) =>
  ["waiting", "running", "done", "failed"].includes(view.state);

/**
 * Where the backup stands, from the download list: packing with the bytes written so far, done with
 * the landed file's name and size, or failed with the reason and Retry.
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

/** Restore from a file…: opens the file picker, or takes a backup dropped on it. */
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

/** What a restore did: counts, what is left to do, and what failed. */
function ResultLine({
  line,
  openPage,
}: {
  line: RestoreOutcomeLine;
  openPage: (key: string) => void;
}) {
  const { result } = line;
  const r = S.backup.result;
  /** "2 Projects, 1 Agent": what there is of each kind, none of which are left out. */
  const counted = (of: Partial<typeof result.added>) =>
    (["projects", "plugins", "agents", "sessions"] as const)
      .flatMap((kind) => ((of[kind] ?? 0) > 0 ? [r.count(kind, of[kind]!)] : []))
      .join(r.joiner);
  const added = counted(result.added);
  const replaced = counted(result.replaced);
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
      {(added !== "" || skipped > 0 || replaced === "") && (
        <p className="text-foreground">{r.restored(added, skipped)}</p>
      )}
      {replaced !== "" && <p className="text-foreground">{r.replaced(replaced)}</p>}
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
