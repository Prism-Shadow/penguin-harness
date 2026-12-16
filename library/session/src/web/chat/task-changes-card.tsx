/**
 * The files a Task changed, under its reply: one row per file with its line counts, and a row
 * opens that file's diff in the Changes panel.
 */
import { ChangesCard, ICONS } from "@prismshadow/penguin-ui";
import type { TaskChanges } from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";

/** The Task a reply at `atMs` belongs to. */
export function taskAt(
  tasks: readonly TaskChanges[] | undefined,
  atMs: number | undefined,
): TaskChanges | undefined {
  if (atMs === undefined) return undefined;
  return tasks?.find((t) => Date.parse(t.id) <= atMs && atMs <= Date.parse(t.endedAt));
}

export function TaskChangesCard({
  task,
  onOpen,
}: {
  task: TaskChanges;
  onOpen: (task: string, path?: string) => void;
}) {
  return (
    <ChangesCard
      glyph={ICONS.pencil}
      title={S.changes.changed(task.files.length)}
      counts={{
        additions: task.files.reduce((n, f) => n + f.additions, 0),
        deletions: task.files.reduce((n, f) => n + f.deletions, 0),
      }}
      action={{ label: S.changes.view, onClick: () => onOpen(task.id) }}
      rows={task.files.map((file) => ({
        id: file.path,
        path: file.path,
        glyph: ICONS.file,
        tooltip: file.path,
        counts: file,
        onOpen: () => onOpen(task.id, file.path),
      }))}
      showMore={S.chat.showMoreFiles}
      showLess={S.chat.showLess}
    />
  );
}
