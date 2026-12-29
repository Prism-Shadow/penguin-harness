/**
 * How tall the bottom dock (and the narrow merged view) is drawn while docked: the stored ratio's
 * share of the chat page column (dock-state.ts), between the dock's own minimum and a ceiling that
 * leaves the composer whole and a strip of messages above it. In a column too short for all three
 * the dock gives way first, down to its row of tabs, then the strip, never the composer. On a touch
 * screen the dock keeps a minimum in which a finger finds a row, and the strip gives way. An open
 * find bar takes its line from the strip.
 */
import { LAUNCHER_BODY_MIN_HEIGHT } from "./launcher-geometry";

/** The share of the chat page column the stored height ratio may reach. */
export const DOCK_RATIO_MAX = 0.85;
/** The bottom dock's own minimum height (px), kept until the conversation needs the room. */
export const DOCK_MIN_HEIGHT_PX = 140;
/** The same under a finger (px): over its first file the Files panel has 131 px of its own. */
export const DOCK_TOUCH_MIN_HEIGHT_PX = 188;
/**
 * The dock's row of tabs with its two edges, at the largest text size (px): what is left of a dock
 * that has given way.
 */
export const DOCK_BAR_HEIGHT_PX = 46;
/**
 * The least height the message list keeps above the composer (px): some five lines clear of the
 * fade at both ends, and room for the launcher (LAUNCHER_BODY_MIN_HEIGHT).
 */
export const CONVERSATION_MIN_HEIGHT_PX = 180;

/** The measurements the bottom dock's height is decided from (px). */
export interface BottomDockSpace {
  /** The chat page column ([data-dock-host]): the basis of the stored ratio. */
  host: number;
  /**
   * The part of the column below the toolbar ([data-dock-bottom-area]), which the conversation row
   * and the dock share.
   */
  area: number;
  /** What an open find bar adds to the toolbar's height, and so is missing in the area. */
  find?: number;
  /** The composer's height: the part of the row the docked dock never covers. */
  composer: number;
  /** Whether a finger is what points here (`pointer: coarse`). */
  touch: boolean;
}

/** What the dock keeps for itself (px), of an area taken without an open find bar. */
const ownMinimum = (area: number, touch: boolean): number =>
  touch
    ? Math.max(
        DOCK_MIN_HEIGHT_PX,
        Math.min(DOCK_TOUCH_MIN_HEIGHT_PX, area - DOCK_TOUCH_MIN_HEIGHT_PX),
      )
    : DOCK_MIN_HEIGHT_PX;

/** The strip's height (px): shorter by an open find bar's line, as long as the launcher fits in. */
const stripHeight = (find = 0): number =>
  Math.max(LAUNCHER_BODY_MIN_HEIGHT, CONVERSATION_MIN_HEIGHT_PX - find);

/** The tallest the bottom dock is drawn while docked (px), where its boundary's drag stops. */
export function bottomDockMaxHeight({
  host,
  area,
  find,
  composer,
  touch,
}: BottomDockSpace): number {
  const room = Math.max(0, area - composer);
  const least = Math.min(touch ? ownMinimum(area + (find ?? 0), touch) : DOCK_BAR_HEIGHT_PX, room);
  const ceiling = Math.max(room - stripHeight(find), least);
  return Math.floor(Math.min(DOCK_RATIO_MAX * host, ceiling));
}

/** The least the bottom dock is drawn while the conversation leaves it the room (px). */
export function bottomDockMinHeight(space: BottomDockSpace): number {
  return Math.min(
    bottomDockMaxHeight(space),
    Math.round(ownMinimum(space.area + (space.find ?? 0), space.touch)),
  );
}

/** The bottom dock's drawn height (px) for a stored ratio: its share of the column, clamped. */
export function bottomDockHeight(ratio: number, space: BottomDockSpace): number {
  const asked = Math.round(ratio * space.host);
  return Math.min(bottomDockMaxHeight(space), Math.max(bottomDockMinHeight(space), asked));
}

/**
 * The same height as CSS, whose 100% is the area: it follows a window that changes its height in
 * the area's own layout, without the dock's motion.
 */
export function bottomDockHeightCss(
  ratio: number,
  { host, area, find, composer, touch }: BottomDockSpace,
) {
  const column = `(100% + ${host - area}px)`;
  const room = `(100% - ${composer}px)`;
  const own = touch
    ? `max(${DOCK_MIN_HEIGHT_PX}px, min(${DOCK_TOUCH_MIN_HEIGHT_PX}px, 100% + ${(find ?? 0) - DOCK_TOUCH_MIN_HEIGHT_PX}px))`
    : `${DOCK_MIN_HEIGHT_PX}px`;
  const asked = `max(${own}, ${ratio} * ${column})`;
  const least = `min(${touch ? own : `${DOCK_BAR_HEIGHT_PX}px`}, max(0px, ${room}))`;
  const ceiling = `max(${room} - ${stripHeight(find)}px, ${least})`;
  return `min(round(${asked}, 1px), round(down, min(${DOCK_RATIO_MAX} * ${column}, ${ceiling}), 1px))`;
}

/** What the page's foot, the message box with all that stands around it, asks for (px). */
export interface FootSpace {
  /** What the conversation row and the dock share. */
  room: number;
  /** The foot's own room, while the dock stands still beside it whatever the foot asks for. */
  own?: number;
  /** The foot without its text: notices, queued messages, the buttons, the row under the box. */
  around: number;
  /** The text with every line in view, up to its own greatest height. */
  text: number;
  /** One line of it. */
  line: number;
  /** Whether a finger is what points here (`pointer: coarse`). */
  touch: boolean;
}

/**
 * The greatest height of the text in the foot while a dock is docked below, and of the foot itself;
 * null for what has all it asks for. The text gives way first, down to one line: Send and the rows
 * around the box stay in view. Then the foot takes what the dock's minimum held back; past that it
 * scrolls, but keeps half of a very short column.
 */
export function footLimits({ room, own, around, text, line, touch }: FootSpace): {
  text: number | null;
  foot: number | null;
} {
  const half = Math.min(text, room / 2);
  const minimum = ownMinimum(room, touch);
  const share = own ?? Math.max(room - minimum, half);
  if (around + text <= share) return { text: null, foot: null };
  const least = touch ? minimum : DOCK_BAR_HEIGHT_PX;
  const shown = Math.max(Math.floor(share - around), Math.ceil(Math.min(line, text)));
  const most = Math.floor(own ?? Math.max(room - least, half));
  return { text: shown < text ? shown : null, foot: around + shown > most ? most : null };
}
