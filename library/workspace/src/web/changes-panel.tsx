/**
 * The dock's Changes panel: the files one Task changed, the latest unless another is picked, or
 * what every Task together did. One row per file, and a row opens into its diff in place, so the
 * folded rows are the overview.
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

/** Why a file's diff shows less than its counts say; nothing when it shows it all. */
function noteFor(file: WorkspaceChange): string | undefined {
  const changed = file.additions + file.deletions;
  if (changed === 0) return S.changes.empty;
  const shown = file.patch.split("\n").filter((line) => /^[+-]/.test(line)).length;
  return shown < changed ? S.changes.tooLarge : undefined;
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
            key={file.path}
            ref={(el) => {
              if (el) sections.current.set(file.path, el);
              else sections.current.delete(file.path);
            }}
            path={file.path}
            counts={file}
            patch={file.patch}
            note={noteFor(file)}
            mode={mode}
            oneSided={file.status === "added"}
            mark={file.status === "added" && <Pill tone="success">{S.changes.added}</Pill>}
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
  const [files, setFiles] = useState<WorkspaceChange[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    api.getSessionChanges(sessionId, scope === SESSION ? undefined : scope).then(
      (next) => {
        if (!alive) return;
        setFiles(next.files);
        setError(null);
      },
      (err: unknown) => alive && setError(err),
    );
    return () => {
      alive = false;
    };
  }, [sessionId, scope, active, version]);

  if (error !== null) return <EmptyState title={apiErrorText(error)} />;
  if (files === null) return <Waiting rows={4} label={S.changes.loading} className="p-3" />;
  if (files.length === 0) return <EmptyState title={S.changes.none} />;
  return <Changes files={files} target={target} />;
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
  const latest = tasks.at(-1)?.id ?? SESSION;
  const scope = picked ?? latest;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tasks.length > 0 && (
        <div className="shrink-0 border-b border-line-muted px-3 py-2">
          <Select
            aria-label={S.changes.scope}
            value={scope}
            onChange={(e) => setPicked(e.target.value === latest ? null : e.target.value)}
          >
            {[...tasks].reverse().map((task) => (
              <option key={task.id} value={task.id}>
                {task.prompt || formatShortDateTime(task.id)}
              </option>
            ))}
            <option value={SESSION}>{S.changes.wholeSession}</option>
          </Select>
        </div>
      )}
      <ScopeChanges
        key={scope}
        sessionId={sessionId}
        scope={scope}
        active={active}
        target={changesRequest?.task === scope ? changesRequest : null}
      />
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
