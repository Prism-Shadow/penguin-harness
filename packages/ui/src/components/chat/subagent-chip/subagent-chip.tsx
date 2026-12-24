/**
 * The subagent row: what a spawned child session leaves in the parent's transcript (the child's
 * own conversation lives elsewhere, in the app's subagents panel). A full-width bar in the family
 * of the transcript's other collapsed rows — the work group's header, the thinking row: a ruled
 * box on the muted ground, content left-aligned — holding the agent's avatar, its name and a short
 * session id, and its state while there is something to say: at work, waiting, waiting for an
 * approval anywhere under it (so a nested approval stays discoverable with the panel closed),
 * failed or stopped. One that finished shows no mark. Pressing the row opens the child.
 *
 * The row's accessible name is the caller's and says the state; the mark is decoration beside it.
 */
import { AgentAvatar } from "../../icons/avatars/agent-avatar";
import { TaskStateIcon } from "../../icons/task-state/task-state";
import type { TaskState } from "../../icons/task-state/task-state";

export interface SubagentChipProps {
  /** The child's agent, by name. */
  label: string;
  /** The row's accessible name and tooltip ("Subagent Researcher · Awaiting approval"). */
  name: string;
  /** What the avatar's colour hashes: the agent id, or the session id when none is known. */
  avatarId: string;
  /** The agent's own picture, when it has one (`AgentAvatar`'s `src`). */
  avatarSrc?: string | undefined;
  /** A short id after the name (the child session's), telling two runs of one agent apart. */
  tag?: string;
  state: TaskState;
  onOpen?: () => void;
}

export function SubagentChip({
  label,
  name,
  avatarId,
  avatarSrc,
  tag,
  state,
  onOpen,
}: SubagentChipProps) {
  return (
    <button
      type="button"
      aria-label={name}
      data-tooltip={name}
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-md border border-line bg-surface-muted px-3 py-2 text-left transition-colors duration-150 hover:bg-line-muted"
    >
      <AgentAvatar id={avatarId} size={16} src={avatarSrc} />
      <span className="min-w-0 truncate text-xs font-medium text-fg">{label}</span>
      {tag !== undefined && tag !== "" && (
        <span className="shrink-0 font-mono text-xs text-fg-subtle">{tag}</span>
      )}
      {state !== "done" && <TaskStateIcon state={state} size="sm" />}
      <span className="min-w-0 flex-1" />
    </button>
  );
}
