/**
 * The scheduled tasks of each Project on each server (this one: `machineId` null), as this window
 * last read them. The session list's alarm clocks and the dock's panel read them from here, so they
 * can't disagree.
 *
 * No server tells of a task file that an Agent writes, so readers say when to look again: on
 * another conversation, on the schedule events, when a turn ends, after a write, and slowly while
 * the panel is on screen; a window that gets the focus back looks by itself. A list stays while
 * it is read again, and for as long as the window: a row's mark never blinks.
 */
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { ProjectScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import * as api from "@prismshadow/penguin-web/internal";
import { failureNode, type UserEventHandler } from "@prismshadow/penguin-web/internal";

interface Entry {
  projectId: string;
  machineId: string | null;
  /** Null until the server has answered once. */
  items: ProjectScheduleItem[] | null;
  /** Why the last read failed; the panel says it while `items` is null. */
  error: ReactNode;
  inflight: Promise<void> | null;
  /** How many readers show this list. */
  readers: number;
}

const entries = new Map<string, Entry>();
const keyOf = (projectId: string, machineId: string | null) => `${projectId}\0${machineId ?? ""}`;

function entryFor(projectId: string, machineId: string | null): Entry {
  const key = keyOf(projectId, machineId);
  let entry = entries.get(key);
  if (entry === undefined) {
    entry = { projectId, machineId, items: null, error: null, inflight: null, readers: 0 };
    entries.set(key, entry);
  }
  return entry;
}

const peek = (projectId: string | null, machineId: string | null): Entry | undefined =>
  projectId === null ? undefined : entries.get(keyOf(projectId, machineId));

let version = 0;
const listeners = new Set<() => void>();
function notify(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

/** The list as last read, or null while that server has never answered. */
export const scheduleItems = (
  projectId: string | null,
  machineId: string | null = null,
): ProjectScheduleItem[] | null => peek(projectId, machineId)?.items ?? null;

export const scheduleError = (
  projectId: string | null,
  machineId: string | null = null,
): ReactNode => peek(projectId, machineId)?.error ?? null;

/** This server's list and those of the machines that have answered; null until this server has. */
export function scheduleItemsAcross(
  projectId: string | null,
  machineIds: readonly string[],
): ProjectScheduleItem[] | null {
  const local = scheduleItems(projectId);
  if (local === null) return null;
  return [...local, ...machineIds.flatMap((id) => scheduleItems(projectId, id) ?? [])];
}

/** Reads one list again; those who ask while it is on its way share the answer. */
export function refreshSchedules(
  projectId: string | null,
  machineId: string | null = null,
): Promise<void> {
  if (projectId === null) return Promise.resolve();
  const entry = entryFor(projectId, machineId);
  if (entry.inflight) return entry.inflight;
  // A read that a write has overtaken knows the task as it was before.
  const overtaken = () => entry.inflight !== request;
  const request: Promise<void> = (async () => {
    try {
      const { schedules } = await api.listProjectSchedules(projectId, machineId);
      if (overtaken()) return;
      entry.items = schedules;
      entry.error = null;
    } catch (e) {
      if (overtaken()) return;
      entry.error = failureNode(e, { what: "a Project's scheduled tasks could not be listed" });
    }
    entry.inflight = null;
    notify();
  })();
  entry.inflight = request;
  return request;
}

/** The answer to a write is that task's row: it is in the list at once. */
export function noteSavedSchedule(
  projectId: string,
  saved: ProjectScheduleItem,
  machineId: string | null = null,
): void {
  const entry = peek(projectId, machineId);
  if (entry === undefined) return;
  entry.inflight = null;
  if (entry.items === null) return;
  const at = entry.items.findIndex((i) => i.agentId === saved.agentId && i.name === saved.name);
  entry.items = at < 0 ? [...entry.items, saved] : entry.items.with(at, saved);
  notify();
}

/** Counts a reader until released: only a list that is shown is read again by itself. */
export function retainSchedules(
  projectId: string | null,
  machineId: string | null = null,
): () => void {
  if (projectId === null) return () => {};
  const entry = entryFor(projectId, machineId);
  entry.readers += 1;
  return () => void (entry.readers -= 1);
}

/** Something happened to a task there: its list is read again if it is shown. */
export function noteScheduleEvent(projectId: string, machineId: string | null = null): void {
  if (peek(projectId, machineId)?.readers) void refreshSchedules(projectId, machineId);
}

export const scheduleUserEvents: UserEventHandler = {
  event: (ev, source) => {
    if (ev.type === "schedule_fired" || ev.type === "schedule_queued")
      noteScheduleEvent(ev.projectId, source);
  },
};

const onFocus = (): void => {
  if (document.visibilityState !== "visible") return;
  for (const { projectId, machineId } of [...entries.values()])
    noteScheduleEvent(projectId, machineId);
};

export function subscribeSchedules(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onFocus);
  };
}

/** Keeps the lists of `servers` loaded, and reads them again when `refreshKey` changes. */
function useSchedulesOf(
  projectId: string | null,
  servers: readonly (string | null)[],
  refreshKey: string,
) {
  const seen = useSyncExternalStore(
    subscribeSchedules,
    () => version,
    () => version,
  );
  /** As one string: the same machines in another array change nothing. */
  const key = JSON.stringify(servers);
  const stable = useMemo(() => JSON.parse(key) as (string | null)[], [key]);
  useEffect(() => {
    const releases = stable.map((machineId) => retainSchedules(projectId, machineId));
    return () => releases.forEach((release) => release());
  }, [projectId, stable]);
  useEffect(() => {
    for (const machineId of stable) void refreshSchedules(projectId, machineId);
  }, [projectId, stable, refreshKey]);
  return { seen, stable };
}

/** Every Agent's tasks in a Project on one server; `refreshKey` is the conversation on screen. */
export function useProjectSchedules(
  projectId: string | null,
  refreshKey: string,
  machineId: string | null = null,
): { items: ProjectScheduleItem[] | null; error: ReactNode } {
  useSchedulesOf(projectId, [machineId], refreshKey);
  return {
    items: scheduleItems(projectId, machineId),
    error: scheduleError(projectId, machineId),
  };
}

/** The same on this server and on each of `machineIds`, joined. */
export function useSchedulesAcross(
  projectId: string | null,
  machineIds: readonly string[],
  refreshKey: string,
): ProjectScheduleItem[] | null {
  const { seen, stable } = useSchedulesOf(projectId, [null, ...machineIds], refreshKey);
  return useMemo(
    () => scheduleItemsAcross(projectId, stable.slice(1) as string[]),
    // The lists change exactly when `seen` does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seen, projectId, stable],
  );
}
