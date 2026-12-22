/**
 * Where the main window was, and where it opens next time: its size and place, whether it was
 * maximized or in full screen, and the display it stood on. Pure path, file and geometry logic, no
 * Electron imports (unit-tested); main.ts hands in the window and the displays.
 *
 * The record is `<data root>/desktop-window.json`: it belongs to the installation, not to a page's
 * storage, and the shell needs it before any page has loaded. It is written a second after the
 * window last moved, and when the window closes, never on the move events themselves; a place just
 * written is not written again.
 *
 * Only the main window is remembered. It is the one window a launch opens. The others are opened by
 * hand and gone with the app, and they cannot overwrite the main window's place with their own.
 * New Window opens a step on from the last one opened (besideWindow); a preview or a terminal keeps the
 * size and the place this app gives it (APP_WINDOW_OPTIONS in util.ts, guardOpenedWindow in
 * main.ts).
 *
 * How the window comes back:
 *
 * - On the display it was on, found by its id and name (its name alone when the system numbered it
 *   anew), at the same distance from that display's corner, so rearranged displays take the window
 *   along. While that display has the same room as before, the window stands exactly as it was
 *   left, partly past an edge included.
 * - With less or other room, it is pulled whole into that display, and shrunk where it must be.
 * - With the display gone, it keeps its place if another display now covers it, and is otherwise
 *   centered on the primary display.
 * - Wherever it lands, its top row can be reached with the pointer: a window that cannot be
 *   dragged is as good as lost.
 *
 * A missing or unreadable record opens the window at its default size, which the system centers.
 */
import fs from "node:fs";
import path from "node:path";
import { APP_MIN_SIZE } from "./util.js";

/** File name, inside the data root. */
export const WINDOW_PLACE_FILE = "desktop-window.json";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of Electron's `Display` this reads. */
export interface PlaceDisplay {
  id: number;
  label: string;
  /** The display without the menu bar, the Dock or the taskbar. */
  workArea: Rect;
}

export interface WindowPlace {
  /** The window's bounds while it is neither maximized nor in full screen. */
  bounds: Rect;
  maximized: boolean;
  fullScreen: boolean;
  /** The display it stood on, as it was then. */
  display: PlaceDisplay;
}

/** How to open the window: without `x` and `y` the system centers it. */
export interface WindowOpening {
  bounds: { width: number; height: number; x?: number; y?: number };
  maximized: boolean;
  fullScreen: boolean;
}

/** The size of a window nobody has sized yet. */
const DEFAULT_SIZE = { width: 1280, height: 860 };
/** How far a new window stands from the one opened before it, down and to the right. */
const CASCADE = 28;
/** How much of the window's top row has to be on a display for a pointer to take hold of it. */
const GRIP = { width: 160, height: 40 };

// --- the record --------------------------------------------------------------

export function windowPlacePath(dataRoot: string): string {
  return path.join(dataRoot, WINDOW_PLACE_FILE);
}

function rectOf(value: unknown): Rect | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const rect = { x, y, width, height } as Rect;
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

/** The recorded place, or null when there is none this build can read. */
export function readWindowPlace(dataRoot: string): WindowPlace | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(windowPlacePath(dataRoot), "utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { bounds, maximized, fullScreen, display } = parsed as Record<string, unknown>;
  const rect = rectOf(bounds);
  if (rect === null || typeof display !== "object" || display === null) return null;
  const { id, label, workArea } = display as Record<string, unknown>;
  const area = rectOf(workArea);
  if (typeof id !== "number" || area === null) return null;
  return {
    bounds: rect,
    maximized: maximized === true,
    fullScreen: fullScreen === true,
    display: { id, label: typeof label === "string" ? label : "", workArea: area },
  };
}

/** Writes the place. Throws on failure: the caller decides how to report it. */
export function writeWindowPlace(dataRoot: string, place: WindowPlace): void {
  const file = windowPlacePath(dataRoot);
  // Write-then-rename: a crash mid-write leaves the previous record, not half of this one.
  const staging = `${file}.tmp`;
  fs.writeFileSync(staging, `${JSON.stringify(place, null, 2)}\n`);
  fs.renameSync(staging, file);
}

// --- opening -----------------------------------------------------------------

/** The display the window stood on, if it is there now. Equal monitors share a name, not an id. */
function displayAgain(
  was: PlaceDisplay,
  displays: readonly PlaceDisplay[],
): PlaceDisplay | undefined {
  const named = displays.filter((display) => display.label === was.label);
  return (
    named.find((display) => display.id === was.id) ?? (was.label !== "" ? named[0] : undefined)
  );
}

/** Whether a pointer can take hold of the window's top row on some display. */
function reachable(bounds: Rect, displays: readonly PlaceDisplay[]): boolean {
  return displays.some(({ workArea: area }) => {
    const across =
      Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
    return (
      across >= Math.min(GRIP.width, bounds.width) &&
      bounds.y >= area.y &&
      bounds.y + GRIP.height <= area.y + area.height
    );
  });
}

/** `size` no larger than the area and no smaller than the least a window opens at. */
function fittingSize(
  size: { width: number; height: number },
  area: Rect,
): { width: number; height: number } {
  return {
    width: Math.max(APP_MIN_SIZE.width, Math.min(size.width, area.width)),
    height: Math.max(APP_MIN_SIZE.height, Math.min(size.height, area.height)),
  };
}

/** The whole window inside the area, moved no further than it takes. */
function pulledInto(bounds: Rect, area: Rect): Rect {
  const size = fittingSize(bounds, area);
  const within = (at: number, length: number, start: number, room: number) =>
    Math.max(start, Math.min(at, start + room - length));
  return {
    x: Math.round(within(bounds.x, size.width, area.x, area.width)),
    y: Math.round(within(bounds.y, size.height, area.y, area.height)),
    ...size,
  };
}

function centeredIn(bounds: Rect, area: Rect): Rect {
  const size = fittingSize(bounds, area);
  return {
    x: Math.round(area.x + (area.width - size.width) / 2),
    y: Math.round(area.y + (area.height - size.height) / 2),
    ...size,
  };
}

/**
 * Where a new window opens: on the display of the window it was opened from, in that one's size, a
 * step down and to the right of the window opened last, so that each of them can be seen. At the
 * display's far edge it starts over from the near one, and it is never as large as the display, or
 * it would hide the others.
 *
 * `last` is the window opened before it, null when that one is gone or on another display: the step
 * is then from the window in front. `open` is where the app's windows stand; a place one of them
 * has is passed over, for as long as another is left.
 */
export function besideWindow(
  front: Rect,
  area: Rect,
  last: Rect | null = null,
  open: readonly Rect[] = [],
): Rect {
  const size = fittingSize(front, {
    ...area,
    width: area.width - CASCADE,
    height: area.height - CASCADE,
  });
  const along = (at: number, length: number, start: number, room: number) =>
    at + CASCADE + length > start + room ? start : Math.max(start, at + CASCADE);
  const step = ({ x, y }: { x: number; y: number }) => ({
    x: along(x, size.width, area.x, area.width),
    y: along(y, size.height, area.y, area.height),
  });
  const taken = ({ x, y }: { x: number; y: number }) =>
    open.some(
      (other) => Math.abs(other.x - x) < CASCADE / 2 && Math.abs(other.y - y) < CASCADE / 2,
    );
  let at = step(last ?? front);
  for (let left = open.length; left > 0 && taken(at); left -= 1) at = step(at);
  return { ...at, ...size };
}

/** Where the main window opens, from its recorded place and the displays there are now. */
export function windowOpening(
  place: WindowPlace | null,
  displays: readonly PlaceDisplay[],
  primary: PlaceDisplay,
): WindowOpening {
  if (place === null) {
    return {
      bounds: fittingSize(DEFAULT_SIZE, primary.workArea),
      maximized: false,
      fullScreen: false,
    };
  }
  const { maximized, fullScreen, display: was } = place;
  const now = displayAgain(was, displays);
  let bounds = {
    ...place.bounds,
    width: Math.max(APP_MIN_SIZE.width, place.bounds.width),
    height: Math.max(APP_MIN_SIZE.height, place.bounds.height),
  };
  if (now === undefined) {
    if (!reachable(bounds, displays)) bounds = centeredIn(bounds, primary.workArea);
  } else {
    const area = now.workArea;
    bounds.x += area.x - was.workArea.x;
    bounds.y += area.y - was.workArea.y;
    const sameRoom = area.width === was.workArea.width && area.height === was.workArea.height;
    if (!sameRoom || !reachable(bounds, displays)) bounds = pulledInto(bounds, area);
  }
  return { bounds, maximized, fullScreen };
}

// --- following the window ----------------------------------------------------

/** What changes the place. */
const PLACE_EVENTS = [
  "move",
  "resize",
  "maximize",
  "unmaximize",
  "enter-full-screen",
  "leave-full-screen",
] as const;

/** The part of a BrowserWindow this follows. */
export interface PlacedWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  getNormalBounds(): Rect;
  on(event: (typeof PLACE_EVENTS)[number] | "close", listener: () => void): unknown;
}

/** How long the window rests before its place is written: past a drag, and past the full-screen animation. */
export const PLACE_REST_MS = 1_000;

/**
 * Records the window's place: once it has rested for PLACE_REST_MS, and at once when it closes
 * (into the tray too, and on the way out of the app).
 */
export function followWindowPlace(
  target: PlacedWindow,
  deps: { displayOf: (bounds: Rect) => PlaceDisplay; write: (place: WindowPlace) => void },
): void {
  let resting: ReturnType<typeof setTimeout> | null = null;
  let written = "";
  const record = (): void => {
    if (resting !== null) clearTimeout(resting);
    resting = null;
    // A minimized window reports neither state it goes back to; what was recorded before stands.
    if (target.isDestroyed() || target.isMinimized()) return;
    const bounds = target.getNormalBounds();
    const { id, label, workArea } = deps.displayOf(bounds);
    const place: WindowPlace = {
      bounds,
      maximized: target.isMaximized(),
      fullScreen: target.isFullScreen(),
      display: { id, label, workArea },
    };
    const text = JSON.stringify(place);
    if (text === written) return;
    deps.write(place);
    written = text;
  };
  const rest = (): void => {
    if (resting !== null) clearTimeout(resting);
    resting = setTimeout(record, PLACE_REST_MS);
  };
  for (const event of PLACE_EVENTS) target.on(event, rest);
  target.on("close", record);
}
