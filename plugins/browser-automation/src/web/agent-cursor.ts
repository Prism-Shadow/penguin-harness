/**
 * The agent's cursor in each tab, as the server's events tell it: where the agent's pointer is
 * going (a gesture's points with their times, from `builtin_browser_pointer` or an activity
 * event's `pointer`), and what the agent last started doing there (`builtin_browser_activity`),
 * for the short label beside the cursor.
 *
 * A gesture is replayed in this window from the moment it arrived: the cursor follows its points
 * at their own pace, and rests on the last one until the next gesture. The label is the latest
 * action and stays until the next one starts, so it does not blink off between two commands.
 * Both are this window's display only; nothing here is sent anywhere.
 */
import type {
  BuiltinBrowserAction,
  BuiltinBrowserPointerKind,
  BuiltinBrowserServerEvent,
} from "@prismshadow/penguin-server/api";

export interface CursorPoint {
  x: number;
  y: number;
  /** Ms after the gesture's first point. */
  at: number;
}

/** One gesture as it arrived, and when (this window's clock). */
export interface CursorTrack {
  kind: BuiltinBrowserPointerKind;
  points: readonly CursorPoint[];
  receivedAt: number;
}

/** How long a click's press mark shows after the click arrives. */
export const PRESS_MARK_MS = 320;

/**
 * Where the cursor is `elapsed` ms into a gesture: between the two points around that time,
 * proportionally, or on the last point once the gesture is over. Null for a gesture with no point.
 */
export function pointAlong(
  points: readonly CursorPoint[],
  elapsed: number,
): { x: number; y: number } | null {
  const first = points[0];
  if (first === undefined) return null;
  if (elapsed <= first.at) return { x: first.x, y: first.y };
  for (let i = 1; i < points.length; i++) {
    const to = points[i]!;
    if (elapsed > to.at) continue;
    const from = points[i - 1]!;
    const span = to.at - from.at;
    const t = span <= 0 ? 1 : (elapsed - from.at) / span;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  }
  const last = points[points.length - 1]!;
  return { x: last.x, y: last.y };
}

/** The cursor of a track at `now`: where it is, and whether a click's press mark shows. */
export function cursorAt(
  track: CursorTrack,
  now: number,
): { x: number; y: number; pressed: boolean } | null {
  const elapsed = Math.max(0, now - track.receivedAt);
  const point = pointAlong(track.points, elapsed);
  if (point === null) return null;
  return { ...point, pressed: track.kind === "click" && elapsed < PRESS_MARK_MS };
}

/** Whether a track is still moving (or its press mark showing) at `now`. */
export function trackLive(track: CursorTrack, now: number): boolean {
  const end = track.points[track.points.length - 1]?.at ?? 0;
  return now - track.receivedAt <= Math.max(end, track.kind === "click" ? PRESS_MARK_MS : 0);
}

const tracks = new Map<number, CursorTrack>();
const labels = new Map<number, BuiltinBrowserAction>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** A gesture as an event carries it. */
interface Gesture {
  kind: BuiltinBrowserPointerKind;
  points: readonly CursorPoint[];
}

/**
 * The gesture an activity event carries in its `pointer`, if any: the server may send the pointer
 * there (and over a machine's hub) rather than as its own event; both are drawn the same.
 */
function gestureOf(event: object): Gesture | null {
  const pointer = (event as { pointer?: Partial<Gesture> }).pointer;
  if (pointer === undefined || !Array.isArray(pointer.points) || pointer.kind === undefined) {
    return null;
  }
  return { kind: pointer.kind, points: pointer.points };
}

/** Takes in one browser event: a pointer gesture or an action starting moves or labels a tab's cursor. */
export function noteCursorEvent(event: BuiltinBrowserServerEvent, now: number): void {
  if (event.type === "builtin_browser_pointer") {
    tracks.set(event.tabId, { kind: event.kind, points: event.points, receivedAt: now });
    changed();
  } else if (event.type === "builtin_browser_activity" && event.busy) {
    const gesture = gestureOf(event);
    if (gesture !== null) tracks.set(event.tabId, { ...gesture, receivedAt: now });
    if (gesture === null && labels.get(event.tabId) === event.action) return;
    labels.set(event.tabId, event.action);
    changed();
  } else if (event.type === "builtin_browser_close") {
    forgetCursor(event.tabId);
  }
}

/** The tab is gone, or the agent let it go: its cursor and label go too. */
export function forgetCursor(tabId: number): void {
  if (!tracks.delete(tabId) && !labels.delete(tabId)) return;
  labels.delete(tabId);
  changed();
}

export function cursorTrack(tabId: number): CursorTrack | undefined {
  return tracks.get(tabId);
}

export function cursorLabel(tabId: number): BuiltinBrowserAction | undefined {
  return labels.get(tabId);
}

export function subscribeCursor(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function cursorVersion(): number {
  return version;
}
