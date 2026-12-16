/**
 * The dock's Changes panel: the files one Task changed, the latest unless another is picked, what
 * every Task together did, or, in a git repository, what is not committed yet. One row per file,
 * and a row opens into its diff in place, so the folded rows are the overview.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronDown,
  DiffFoldAll,
  DiffModeToggle,
  Dropdown,
  EmptyState,
  FileDiff,
  ICON_SIZE,
  ICONS,
  LineCountsLabel,
  MenuItem,
  MenuSeparator,
  useDiffMode,
  Waiting,
} from "@prismshadow/penguin-ui";
import type { DiffMode, LineCounts, MenuItemProps } from "@prismshadow/penguin-ui";
import {
  api,
  apiErrorText,
  S,
  useChatSession,
  workspaceFilePath,
} from "@prismshadow/penguin-web/internal";
import type { DockPanelBodyProps } from "@prismshadow/penguin-library-session/web";
import type { ChangedFile, TaskChanges, WorkspaceChange } from "../types";

/** Whether a patch leaves the text as it was and changes only how its lines end. */
function sameText(patch: string): boolean {
  const lines = patch.split("\n").filter((line) => /^[ +-]/.test(line));
  // Each side with its context, so that a line which only moved counts as a change.
  const without = (sign: string) =>
    lines
      .filter((line) => !line.startsWith(sign))
      .map((line) => line.slice(1).replace(/\r$/, ""))
      .join("\n");
  return lines.length > 0 && without("+") === without("-");
}

/** What a file's hunks do not say, or say wrongly; nothing when they tell it all. */
function noteFor(file: WorkspaceChange): string | undefined {
  if (file.binary) return S.changes.binary;
  const changed = file.additions + file.deletions;
  if (changed === 0 && file.status === "renamed") return undefined;
  if (changed === 0) return file.status === "modified" ? S.changes.modeOnly : S.changes.empty;
  const shown = file.patch.split("\n").filter((line) => /^[+-]/.test(line)).length;
  if (shown < changed) return S.changes.tooLarge;
  return sameText(file.patch) ? S.changes.lineBreaks : undefined;
}

/** What a file's row opens into: its hunks, unless both sides of them would read the same. */
function contentOf(file: WorkspaceChange): { patch: string; note: string | undefined } {
  const note = noteFor(file);
  return { patch: note === S.changes.lineBreaks ? "" : file.patch, note };
}

/** A file that was only renamed has nothing to open. */
const opens = (file: WorkspaceChange) => file.patch !== "" || noteFor(file) !== undefined;

const SESSION = "session";
const UNCOMMITTED = "uncommitted";

/** Changed files, or why there are none to show. */
type Loaded = { files: WorkspaceChange[] } | { error: unknown };

/** What the editing tools did in one Task, or in all of them; null until it is read, or when off. */
function useRecorded(sessionId: string, scope: string | null, active: boolean): Loaded | null {
  const { settledTurnSignal } = useChatSession();
  // A Task that has ended changes no more; the whole Session does with each one.
  const version = scope === SESSION ? settledTurnSignal : 0;
  const [read, setRead] = useState<{ scope: string; loaded: Loaded } | null>(null);
  useEffect(() => {
    if (!active || scope === null) return;
    let alive = true;
    api.getSessionChanges(sessionId, scope === SESSION ? undefined : scope).then(
      ({ files }) => alive && setRead({ scope, loaded: { files } }),
      (error: unknown) => alive && setRead({ scope, loaded: { error } }),
    );
    return () => {
      alive = false;
    };
  }, [sessionId, scope, active, version]);
  return read?.scope === scope ? read.loaded : null;
}

/**
 * What git has not committed: false outside a repository, null until it is known. Anything can
 * change it, so besides after each Task it is read on every return to the panel or the page, and
 * when `chosen` turns on.
 */
function useUncommitted(
  sessionId: string,
  active: boolean,
  chosen: boolean,
): Loaded | false | null {
  const { settledTurnSignal } = useChatSession();
  const [loaded, setLoaded] = useState<Loaded | false | null>(null);
  useEffect(() => {
    if (!active) return;
    let latest = 0;
    const read = () => {
      const mine = ++latest;
      api.getUncommittedChanges(sessionId).then(
        ({ files }) => mine === latest && setLoaded(files !== null && { files }),
        (error: unknown) => mine === latest && setLoaded({ error }),
      );
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      latest = -1;
      window.removeEventListener("focus", read);
    };
  }, [sessionId, active, chosen, settledTurnSignal]);
  return loaded;
}

function total(files: readonly ChangedFile[]): LineCounts {
  const sum = (of: keyof LineCounts) => files.reduce((n, file) => n + file[of], 0);
  return { additions: sum("additions"), deletions: sum("deletions") };
}

/** Whose changes are shown, as the panel's title; a menu when there is a choice. */
function ScopePicker({
  tasks,
  uncommitted,
  value,
  onPick,
}: {
  tasks: readonly TaskChanges[];
  /** Whether what git has not committed can be chosen. */
  uncommitted: boolean;
  value: string;
  onPick: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const task = tasks.find(({ id }) => id === value);
  const title =
    task !== undefined
      ? S.changes.turn(task.turn)
      : value === SESSION
        ? S.changes.wholeSession
        : S.changes.uncommitted;
  const words = (
    <>
      <span className="shrink-0 text-sm font-medium">{title}</span>
      {task !== undefined && (
        <span className="min-w-0 truncate text-xs text-fg-subtle">{task.prompt}</span>
      )}
    </>
  );
  if (tasks.length === 0) return <h2 className="flex min-w-0 flex-1 px-1.5">{words}</h2>;
  const row = (id: string, label: ReactNode, rest?: Partial<MenuItemProps>) => (
    <MenuItem
      key={id}
      density="sm"
      checked={id === value}
      label={label}
      onSelect={() => {
        setOpen(false);
        onPick(id);
      }}
      {...rest}
    />
  );
  return (
    <Dropdown
      open={open}
      setOpen={setOpen}
      className="flex min-w-0 flex-1"
      menuClass="w-96 max-w-[calc(100vw-2rem)]"
      portal={{ direction: "down", align: "left" }}
      button={
        <button
          type="button"
          aria-label={S.changes.scope(title)}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-7 max-w-full min-w-0 items-center gap-2 rounded-md px-1.5 transition-colors duration-150 hover:bg-control-hover"
        >
          {words}
          <ChevronDown size={ICON_SIZE.caretDense} className="shrink-0 text-fg-subtle" />
        </button>
      }
    >
      {uncommitted && row(UNCOMMITTED, S.changes.uncommitted)}
      {row(SESSION, S.changes.wholeSession)}
      <MenuSeparator />
      {[...tasks].reverse().map(({ id, turn, prompt, files }) =>
        row(
          id,
          <span className="flex gap-2">
            <span className="shrink-0 tabular-nums">{S.changes.turn(turn)}</span>
            <span className="min-w-0 truncate font-normal text-fg-subtle">{prompt}</span>
          </span>,
          {
            trailing: <LineCountsLabel counts={total(files)} />,
            // On the row, so a prompt that is cut off shows whole beside the menu, not over it.
            "data-tooltip": prompt,
            "data-tooltip-content": "text",
            "data-tooltip-placement": "right",
          },
        ),
      )}
    </Dropdown>
  );
}

/** The changed files, each opening into its diff; `target` is the one asked for, scrolled to. */
function Files({
  files,
  workspace,
  opened,
  onToggle,
  mode,
  target,
}: {
  files: readonly WorkspaceChange[];
  workspace: string;
  opened: ReadonlySet<string>;
  onToggle: (path: string) => void;
  mode: DiffMode;
  target: { path?: string } | null;
}) {
  const sections = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (target?.path !== undefined) {
      sections.current.get(target.path)?.scrollIntoView({ block: "start" });
    }
  }, [target]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {files.map((file) => (
        <FileDiff
          // A file that became a link, or the reverse, is there twice: gone, and new.
          key={`${file.status} ${file.path}`}
          ref={(el) => {
            if (el) sections.current.set(file.path, el);
            else sections.current.delete(file.path);
          }}
          path={file.path}
          fullPath={workspaceFilePath(workspace, file.path)}
          previousPath={file.previousPath}
          kind={file.status}
          kindLabel={S.changes[file.status]}
          counts={file}
          {...contentOf(file)}
          mode={mode}
          open={opened.has(file.path)}
          onToggle={() => onToggle(file.path)}
        />
      ))}
    </div>
  );
}

function SessionChanges({
  sessionId,
  workspace,
  tasks,
  active,
}: {
  sessionId: string;
  workspace: string;
  tasks: readonly TaskChanges[];
  active: boolean;
}) {
  const { changesRequest } = useChatSession();
  /** Null follows the latest Task. */
  const [picked, setPicked] = useState<string | null>(changesRequest?.task ?? null);
  const [mode, setMode] = useDiffMode();
  /** Which files are open, once the reader opened or folded any in this scope. */
  const [folds, setFolds] = useState<{ scope: string; open: ReadonlySet<string> } | null>(null);

  const uncommitted = useUncommitted(sessionId, active, picked === UNCOMMITTED);
  const latest = tasks.at(-1)?.id ?? UNCOMMITTED;
  const scope = picked === UNCOMMITTED && uncommitted === false ? latest : (picked ?? latest);
  const recorded = useRecorded(sessionId, scope === UNCOMMITTED ? null : scope, active);
  const loaded = scope === UNCOMMITTED ? uncommitted || null : recorded;

  useEffect(() => {
    if (changesRequest === null) return;
    const { task, path } = changesRequest;
    setPicked(task);
    if (path === undefined) return;
    setFolds((was) => ({
      scope: task,
      open: new Set(was?.scope === task ? was.open : []).add(path),
    }));
  }, [changesRequest]);

  if (tasks.length === 0 && uncommitted === false) return <EmptyState title={S.changes.none} />;

  const files = loaded !== null && "files" in loaded ? loaded.files : [];
  const opened =
    folds?.scope === scope ? folds.open : new Set(files.length === 1 ? [files[0]!.path] : []);
  const foldable = files.filter(opens);
  const anyOpen = foldable.some((file) => opened.has(file.path));
  const fold = (open: ReadonlySet<string>) => setFolds({ scope, open });
  const toggle = (path: string) => {
    const next = new Set(opened);
    if (!next.delete(path)) next.add(path);
    fold(next);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-muted ps-1.5 pe-3">
        <ScopePicker
          tasks={tasks}
          uncommitted={Boolean(uncommitted)}
          value={scope}
          onPick={(next) => setPicked(next === latest ? null : next)}
        />
        {files.length > 0 && (
          <>
            <span className="flex shrink-0 items-baseline gap-2 text-xs text-fg-subtle">
              {S.changes.files(files.length)}
              <LineCountsLabel counts={total(files)} />
            </span>
            {foldable.length > 0 && (
              <>
                <DiffFoldAll
                  anyOpen={anyOpen}
                  onToggle={() => fold(new Set(anyOpen ? [] : foldable.map((file) => file.path)))}
                  labels={{ open: S.changes.openAll, fold: S.changes.foldAll }}
                />
                <DiffModeToggle mode={mode} onChange={setMode} label={S.changes.split} />
              </>
            )}
          </>
        )}
      </div>
      {loaded === null ? (
        <Waiting rows={4} label={S.changes.loading} className="p-3" />
      ) : "error" in loaded ? (
        <EmptyState title={apiErrorText(loaded.error)} />
      ) : files.length === 0 ? (
        <EmptyState title={scope === UNCOMMITTED ? S.changes.allCommitted : S.changes.none} />
      ) : (
        <Files
          key={scope}
          files={files}
          workspace={workspace}
          opened={opened}
          onToggle={toggle}
          mode={mode}
          target={changesRequest?.task === scope ? changesRequest : null}
        />
      )}
    </div>
  );
}

function ChangesPanel({ active }: DockPanelBodyProps) {
  const { selected, taskChanges } = useChatSession();
  if (!selected) return <EmptyState title={S.changes.title} description={S.dock.draftEmpty} />;
  if (taskChanges === null) return <Waiting rows={4} label={S.changes.loading} className="p-3" />;
  return (
    <SessionChanges
      key={selected.sessionId}
      sessionId={selected.sessionId}
      workspace={selected.workspace}
      tasks={taskChanges}
      active={active}
    />
  );
}

export const changesPanelDefinition = {
  id: "changes",
  label: () => S.changes.title,
  glyph: ICONS.pencil,
  order: 21,
  Body: ChangesPanel,
};
