/**
 * The conversation list without what goes on in its rows. A list decides which rows there are, in
 * what order and under which folder; the marks for a running reply, a request that waits or a task
 * in the background change nothing of that, and each belongs to one row. So whoever lays the list
 * out is given the rows as they were for as long as only such a mark changes, and the row itself
 * reads its conversation as it is now (`useSessionRow`).
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { saysTheSame } from "./keep-rows";

/**
 * A conversation as a list lays it out: without the marks, which are old while the list rests. Its
 * own row has them (`useSessionRow`), and so has a press (`useSessionRowNow`).
 */
export type LaidOutSession = Omit<
  SessionInfo,
  "status" | "pendingApprovalCount" | "backgroundTasks"
>;

/** Whether a conversation is at work: the part of its state that a list is laid out by. */
export const isAtWork = (row: Pick<LaidOutSession, "sessionId">): boolean =>
  (row as SessionInfo).status !== "idle";

/** What only the row itself shows. */
const MARKS: ReadonlySet<string> = new Set<keyof SessionInfo>([
  "pendingApprovalCount",
  "backgroundTasks",
]);

/**
 * Whether a list with either row is laid out alike. The end of a run is not a mark alone: the
 * conversation rises to its place then, as one that starts comes into view.
 */
function standsTheSame(a: SessionInfo, b: SessionInfo): boolean {
  if (a === b) return true;
  if (isAtWork(a) !== isAtWork(b)) return false;
  const one = a as unknown as Record<string, unknown>;
  const other = b as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].every(
    (key) => MARKS.has(key) || key === "status" || saysTheSame(one[key], other[key]),
  );
}

/** One conversation as it was last, shared by every row a list was laid out with for it. */
const lastLive = new WeakMap<LaidOutSession, { row: SessionInfo }>();

/**
 * A laid-out row's conversation as it was last. A row outlives its conversation in the store (it
 * fades out, or keeps its place under the pointer), and the marks it was laid out with may be long
 * over by then.
 */
export const asItWasLast = (row: LaidOutSession): SessionInfo =>
  lastLive.get(row)?.row ?? (row as SessionInfo);

function follow(old: SessionInfo, row: SessionInfo): void {
  const last = lastLive.get(old);
  if (last !== undefined) last.row = row;
  if (old === row) return;
  const shared = last ?? { row };
  lastLive.set(old, shared);
  lastLive.set(row, shared);
}

/**
 * `rows`, each as the row `held` has for it while nothing but its marks differs, and `held` itself
 * while that is so of every row and their order.
 */
export function stillRows(held: SessionInfo[], rows: SessionInfo[]): SessionInfo[] {
  const before = new Map(held.map((row) => [row.sessionId, row]));
  const next = rows.map((row) => {
    const old = before.get(row.sessionId);
    if (old === undefined) return row;
    follow(old, row);
    return standsTheSame(old, row) ? old : row;
  });
  return next.length === held.length && next.every((row, i) => row === held[i]) ? held : next;
}
