/** Which tasks the scheduled-tasks panel shows, in what order, and with what mark. */
import type {
  ProjectScheduleItem,
  ScheduleItem,
  ScheduleStatus,
} from "@prismshadow/penguin-library-session/schedules";

export type ScheduleFilter = "all" | "active" | "paused";
export const SCHEDULE_FILTERS: readonly ScheduleFilter[] = ["all", "active", "paused"];

/** From how many tasks on the panel offers a search and the filter: fewer are read at a glance. */
export const SEARCH_FROM = 10;

/** The tasks bound to one conversation. */
export const sessionSchedules = <T extends Pick<ScheduleItem, "sessionId">>(
  items: readonly T[],
  sessionId: string,
): T[] => items.filter((item) => item.sessionId === sessionId);

/** Its Agent's others: those that open a new conversation, or go to another one. */
export const otherSchedules = <T extends Pick<ProjectScheduleItem, "agentId" | "sessionId">>(
  items: readonly T[],
  agentId: string,
  sessionId: string,
): T[] => items.filter((item) => item.agentId === agentId && item.sessionId !== sessionId);

/** The next to run first; those with no next run after them, by name. */
export function byNextRun<T extends Pick<ScheduleItem, "name" | "nextFireAt">>(
  items: readonly T[],
): T[] {
  const at = (item: T) => (item.nextFireAt === undefined ? Infinity : Date.parse(item.nextFireAt));
  return [...items].sort((a, b) => {
    const [x, y] = [at(a), at(b)];
    return x === y ? a.name.localeCompare(b.name) : x < y ? -1 : 1;
  });
}

/** The conversations a task will still run in: `nextFireAt` is only there for such a one. */
export const pendingScheduleSessions = (items: readonly ScheduleItem[]): Set<string> =>
  new Set(items.flatMap((item) => (item.nextFireAt && item.sessionId ? [item.sessionId] : [])));

/** The tasks of a state (one that is over or invalid stands under "all" only) and a search. */
export function filterSchedules<T extends Pick<ScheduleItem, "status" | "name" | "prompt">>(
  items: readonly T[],
  filter: ScheduleFilter,
  query: string,
): T[] {
  const status = { all: null, active: "active", paused: "disabled" }[filter];
  const q = query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (status === null || item.status === status) &&
      (item.name.toLowerCase().includes(q) || item.prompt.toLowerCase().includes(q)),
  );
}

/** The row's mark; the word for the state stands beside it. */
export const scheduleTone = (status: ScheduleStatus) =>
  (
    ({
      active: "success",
      disabled: "idle",
      done: "stopped",
      expired: "stopped",
      missed: "warning",
      invalid: "error",
    }) as const
  )[status];
