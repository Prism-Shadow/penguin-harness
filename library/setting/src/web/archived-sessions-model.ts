/**
 * What the archive page holds, and what it reads from it: filters, groups with their rows, the
 * selection, and how much of each an action would touch. archived-sessions-state.ts changes it.
 */
import type {
  ArchivedSessionGroup,
  ArchivedSessionSource,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import { sessionBackgroundTasks, type Failure } from "@prismshadow/penguin-web/internal";
import { pageRows, type HeldRows } from "./archived-sessions-paging";

/** The page's filters: the title query, and the two pickers (null = all). */
export interface ArchiveFilters {
  q: string;
  source: ArchivedSessionSource | null;
  projectId: string | null;
}

/**
 * One group's rows: those held from its top through the furthest page read, whether the server
 * has more below them, and the page shown.
 */
export interface GroupRows extends HeldRows {
  /**
   * When these rows were read, or earlier, by the clock of the server they are on: the time of the
   * counts they were asked for with. The counts on the page can be newer, while the rows of the
   * next read are on their way or when that read failed.
   */
  asOf: string | null;
  /** The page shown, 0-based. */
  page: number;
  /** The group is being read from its top (its first read, or the page reading itself again). */
  loading: boolean;
  /** A turn to a page not held yet is on its way: the page shown stays, and the pager waits. */
  turning: boolean;
}

/** A group with nothing read yet. */
export const NO_ROWS: GroupRows = {
  asOf: null,
  sessions: [],
  hasMore: false,
  page: 0,
  loading: false,
  turning: false,
};

/**
 * What an action acts on: some rows by id (a row's own buttons, with the machine of the group
 * they are in and, for a delete, the row's time and whether it is shown running, or with something
 * running in the background, which the delete then stops), or the selection (the bar's), with what
 * it held when a question about it was `asked`: a read unticks what changed while the question is
 * open. That is left alone, and what is said afterwards accounts for it.
 */
export type ArchiveTarget =
  | ({ kind: "ids"; ids: string[]; machineId?: string; until?: string } & Stops)
  | { kind: "selection"; asked?: ArchiveSelection };

/** What a delete stops instead of keeping the Session (ArchivedSessionsBatch). */
export interface Stops {
  evenInUse?: true;
  stopRunning?: true;
}

/** Whether a row shows something running: a run, or what one left in the background. */
export const runsSomething = (row: SessionInfo): boolean =>
  row.status !== "idle" || sessionBackgroundTasks(row) > 0;

/** What a row on screen is known up to: used, archived or unarchived after it, a delete keeps it. */
export function rowTime(rows: GroupRows, row: SessionInfo): string | undefined {
  const { asOf } = rows;
  if (asOf === null) return undefined;
  // A row can tell of activity after the time of its read.
  return Date.parse(row.lastActiveAt) > Date.parse(asOf) ? row.lastActiveAt : asOf;
}

/**
 * A group chosen whole with Select all: every Session its count saw at `until`, loaded or not,
 * but the rows unticked since. Its Project and Workspace ride along, so the batch names the
 * group even if a refresh drops it from the page.
 */
export interface WholeGroup {
  projectId: string;
  workspace: string;
  /** The machine the group is on; absent on this server. */
  machineId?: string;
  /** The time the group's count was read at, by the clock of the server that counted it. */
  until: string;
  /** How many Sessions the group held at `until`. */
  count: number;
  /** Rows unticked since the group was chosen: left out of every action. */
  excluded: ReadonlySet<string>;
}

/** A row picked, as it stood then: a delete keeps it when it was used after `until`. */
export interface PickedRow {
  /** When it was read, by the clock of the server it is on. */
  until: string;
  lastActiveAt: string;
  /** Whether something ran in it then: a delete says so and stops it. */
  runs: boolean;
}

/** What is chosen: rows one by one (by id), and groups whole (by groupKey). */
export interface ArchiveSelection {
  picked: ReadonlyMap<string, PickedRow>;
  wholes: ReadonlyMap<string, WholeGroup>;
}

export const NO_SELECTION: ArchiveSelection = { picked: new Map(), wholes: new Map() };

export interface DeleteRun {
  /** Answered for by the server: deleted, kept or failed. */
  done: number;
  total: number;
  /** It ends with the request now on its way. */
  stopping: boolean;
}

export interface ArchiveState {
  filters: ArchiveFilters;
  /** The groups, newest first; null until the first answer. */
  groups: ArchivedSessionGroup[] | null;
  /** Sum of the groups' counts. */
  total: number;
  /** When the server took the counts on screen; null until the first answer. */
  asOf: string | null;
  /** Groups shown (a multiple of ARCHIVE_GROUP_PAGE). */
  groupLimit: number;
  /** Each shown group's rows, by groupKey. */
  rows: ReadonlyMap<string, GroupRows>;
  /** What is chosen, across groups. */
  selection: ArchiveSelection;
  /** An action is running: its buttons stay disabled until it settles. */
  busy: boolean;
  /** A delete that takes more than one request: how far it is; null when none runs. */
  run: DeleteRun | null;
  /** Why the last read failed — its words and, for a failure, its report; null when it did not. */
  error: Failure | null;
  /** Machines whose archive could not be read this time, by alias. */
  unreachable: string[];
}

/**
 * A group's key: its machine (none for this server), its Project and its Workspace (a path or
 * `temp`), which no id or path can forge. The same path on two machines is two directories.
 */
export const groupKey = (
  group: Pick<ArchivedSessionGroup, "projectId" | "workspace" | "machineId">,
): string => `${group.machineId ?? ""}\0${group.projectId}\0${group.workspace}`;

/** Newest activity first, then Project, machine and Workspace: the order the server lists groups in. */
export function groupOrder(a: ArchivedSessionGroup, b: ArchivedSessionGroup): number {
  if (a.latest !== b.latest) return a.latest > b.latest ? -1 : 1;
  if (a.projectId !== b.projectId) return a.projectId < b.projectId ? -1 : 1;
  const am = a.machineId ?? "";
  const bm = b.machineId ?? "";
  if (am !== bm) return am < bm ? -1 : 1;
  return a.workspace < b.workspace ? -1 : a.workspace > b.workspace ? 1 : 0;
}

/** The groups on screen: the first `groupLimit`. */
export function shownGroups(state: ArchiveState): ArchivedSessionGroup[] {
  return (state.groups ?? []).slice(0, state.groupLimit);
}

/** The rows of one group on screen: its page's, out of those held. */
export function shownRows(rows: GroupRows | undefined): SessionInfo[] {
  return rows === undefined ? [] : pageRows(rows.sessions, rows.page);
}

/** How many Sessions the selection names: the rows picked, and each whole group's count but its unticked rows. */
export function selectedCount(state: ArchiveState): number {
  let n = state.selection.picked.size;
  for (const whole of state.selection.wholes.values()) {
    n += Math.max(0, whole.count - whole.excluded.size);
  }
  return n;
}

/** The rows picked with something running in them that still runs: what a delete stops. */
export function runningPicks(state: ArchiveState): ReadonlySet<string> {
  const out = new Set<string>();
  for (const { sessions } of state.rows.values()) {
    for (const s of sessions) {
      if (state.selection.picked.get(s.sessionId)?.runs && runsSomething(s)) out.add(s.sessionId);
    }
  }
  return out;
}

/** Whether a row of the group `key` is chosen: picked, or in a whole group and not unticked. */
export function isChosen(state: ArchiveState, key: string, sessionId: string): boolean {
  const whole = state.selection.wholes.get(key);
  return whole !== undefined
    ? !whole.excluded.has(sessionId)
    : state.selection.picked.has(sessionId);
}

/**
 * Whether every Session of the group is chosen — what turns its Select all into Deselect all:
 * chosen whole with nothing unticked, or every row picked once all of them are loaded.
 */
export function wholeGroupChosen(state: ArchiveState, group: ArchivedSessionGroup): boolean {
  const key = groupKey(group);
  const whole = state.selection.wholes.get(key);
  if (whole !== undefined) return whole.excluded.size === 0;
  const rows = state.rows.get(key);
  return (
    rows !== undefined &&
    !rows.hasMore &&
    rows.sessions.length > 0 &&
    rows.sessions.length >= group.count &&
    rows.sessions.every((s) => state.selection.picked.has(s.sessionId))
  );
}

/** How many Sessions an action on `target` acts on, as the confirm before a delete counts them. */
export function targetCount(state: ArchiveState, target: ArchiveTarget): number {
  if (target.kind === "ids") return target.ids.length;
  return selectedCount(target.asked ? { ...state, selection: target.asked } : state);
}

/** The rows a question named that were used while it was open: unticked, and still on the page. */
export function usedSinceAsked(state: ArchiveState, target: ArchiveTarget): string[] {
  const asked = target.kind === "selection" ? target.asked?.picked : undefined;
  if (asked === undefined) return [];
  return [...state.rows.values()].flatMap(({ sessions }) =>
    sessions
      .map((s) => s.sessionId)
      .filter((id) => asked.has(id) && !state.selection.picked.has(id)),
  );
}

/** `machineId` as a request names it: none for this server. */
export const onMachine = (machineId: string | undefined): { machineId?: string } =>
  machineId !== undefined ? { machineId } : {};
