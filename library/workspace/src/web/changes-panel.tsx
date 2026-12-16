/**
 * The dock's Changes panel: the files one Task changed, the latest unless another is picked, what
 * every Task together did, or, in a git repository, what is not committed yet. One row per file,
 * and a row opens into its diff in place, so the folded rows are the overview.
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  DiffModeToggle,
  EmptyState,
  FileDiff,
  ICONS,
  LineCountsLabel,
  Pill,
  Select,
  useDiffMode,
  Waiting,
} from "@prismshadow/penguin-ui";
import {
  api,
  apiErrorText,
  formatShortDateTime,
  S,
  useChatSession,
} from "@prismshadow/penguin-web/internal";
import type { DockPanelBodyProps } from "@prismshadow/penguin-library-session/web";
import type { TaskChanges, WorkspaceChange } from "../types";

/** What a file's diff does not say: why lines are missing from it, or what the file was called. */
function noteFor(file: WorkspaceChange): string | undefined {
  if (file.binary) return S.changes.binary;
  const changed = file.additions + file.deletions;
  if (file.previousPath !== undefined) return S.changes.renamedFrom(file.previousPath);
  if (changed === 0) return file.status === "modified" ? S.changes.modeOnly : S.changes.empty;
  const shown = file.patch.split("\n").filter((line) => /^[+-]/.test(line)).length;
  return shown < changed ? S.changes.tooLarge : undefined;
}

function StatusMark({ status }: { status: WorkspaceChange["status"] }) {
  if (status === "added") return <Pill tone="success">{S.changes.added}</Pill>;
  if (status === "deleted") return <Pill tone="danger">{S.changes.deleted}</Pill>;
  if (status === "renamed") return <Pill>{S.changes.renamed}</Pill>;
  return null;
}

function Changes({
  files,
  target,
}: {
  files: readonly WorkspaceChange[];
  target: { path?: string } | null;
}) {
  const [mode, setMode] = useDiffMode();
  const [opened, setOpened] = useState<ReadonlySet<string>>(
    () => new Set(files.length === 1 ? [files[0]!.path] : []),
  );
  const sections = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    const path = target?.path;
    if (path === undefined) return;
    setOpened((was) => new Set(was).add(path));
    sections.current.get(path)?.scrollIntoView({ block: "start" });
  }, [target]);

  const toggle = (path: string) =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const anyOpen = files.some((file) => opened.has(file.path));
  const total = {
    additions: files.reduce((n, f) => n + f.additions, 0),
    deletions: files.reduce((n, f) => n + f.deletions, 0),
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line-muted px-3 text-xs text-fg-subtle">
        <span className="whitespace-nowrap">{S.changes.files(files.length)}</span>
        <LineCountsLabel counts={total} />
        <span className="min-w-0 flex-1" />
        <Button
          size="xs"
          variant="ghost"
          onClick={() => setOpened(new Set(anyOpen ? [] : files.map((file) => file.path)))}
        >
          {anyOpen ? S.changes.foldAll : S.changes.openAll}
        </Button>
        <DiffModeToggle mode={mode} onChange={setMode} label={S.changes.split} />
      </div>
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
            counts={file}
            patch={file.patch}
            note={noteFor(file)}
            mode={mode}
            oneSided={file.status === "added" || file.status === "deleted"}
            mark={<StatusMark status={file.status} />}
            gapLabel={S.changes.hidden}
            open={opened.has(file.path)}
            onToggle={() => toggle(file.path)}
          />
        ))}
      </div>
    </div>
  );
}

const SESSION = "session";
const UNCOMMITTED = "uncommitted";

/** Changed files, or why there are none to show. */
type Loaded = { files: WorkspaceChange[] } | { error: unknown };

function ChangesOrNone({
  loaded,
  none,
  target,
}: {
  loaded: Loaded | null;
  none: string;
  target: { path?: string } | null;
}) {
  if (loaded === null) return <Waiting rows={4} label={S.changes.loading} className="p-3" />;
  if ("error" in loaded) return <EmptyState title={apiErrorText(loaded.error)} />;
  if (loaded.files.length === 0) return <EmptyState title={none} />;
  return <Changes files={loaded.files} target={target} />;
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

function ScopeChanges({
  sessionId,
  scope,
  active,
  target,
}: {
  sessionId: string;
  scope: string;
  active: boolean;
  target: { path?: string } | null;
}) {
  const { settledTurnSignal } = useChatSession();
  // A Task that has ended changes no more; the whole Session does with each one.
  const version = scope === SESSION ? settledTurnSignal : 0;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    api.getSessionChanges(sessionId, scope === SESSION ? undefined : scope).then(
      ({ files }) => alive && setLoaded({ files }),
      (error: unknown) => alive && setLoaded({ error }),
    );
    return () => {
      alive = false;
    };
  }, [sessionId, scope, active, version]);

  return <ChangesOrNone loaded={loaded} none={S.changes.none} target={target} />;
}

function SessionChanges({
  sessionId,
  tasks,
  active,
}: {
  sessionId: string;
  tasks: readonly TaskChanges[];
  active: boolean;
}) {
  const { changesRequest } = useChatSession();
  /** Null follows the latest Task. */
  const [picked, setPicked] = useState<string | null>(changesRequest?.task ?? null);
  useEffect(() => {
    if (changesRequest !== null) setPicked(changesRequest.task);
  }, [changesRequest]);
  const uncommitted = useUncommitted(sessionId, active, picked === UNCOMMITTED);
  const latest = tasks.at(-1)?.id ?? UNCOMMITTED;
  const scope = picked === UNCOMMITTED && uncommitted === false ? latest : (picked ?? latest);

  if (tasks.length === 0) {
    if (uncommitted === null) return <ChangesOrNone loaded={null} none="" target={null} />;
    if (uncommitted === false) return <EmptyState title={S.changes.none} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tasks.length > 0 ? (
        <div className="shrink-0 border-b border-line-muted px-3 py-2">
          <Select
            aria-label={S.changes.scope}
            value={scope}
            onChange={(e) => setPicked(e.target.value === latest ? null : e.target.value)}
          >
            {uncommitted !== false && uncommitted !== null && (
              <option value={UNCOMMITTED}>{S.changes.uncommitted}</option>
            )}
            {[...tasks].reverse().map((task) => (
              <option key={task.id} value={task.id}>
                {task.prompt || formatShortDateTime(task.id)}
              </option>
            ))}
            <option value={SESSION}>{S.changes.wholeSession}</option>
          </Select>
        </div>
      ) : (
        <h2 className="shrink-0 border-b border-line-muted px-3 py-2 text-sm">
          {S.changes.uncommitted}
        </h2>
      )}
      {scope === UNCOMMITTED ? (
        <ChangesOrNone loaded={uncommitted || null} none={S.changes.allCommitted} target={null} />
      ) : (
        <ScopeChanges
          key={scope}
          sessionId={sessionId}
          scope={scope}
          active={active}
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
