/**
 * How tall the bottom dock (and the narrow merged view, which is a bottom surface) is drawn while
 * docked, kept free of the DOM and of the store so the rule is unit-testable. The dock panel
 * renders with it, its boundary drag clamps with it, and the drag overlay previews a
 * landing with it, so the three cannot disagree.
 *
 * The stored preference is a ratio of the chat page column (dock-state.ts). The height drawn is
 * that ratio's share of the column, clamped between the dock's own minimum and a ceiling. The
 * ceiling keeps the conversation row whole: the composer at its full height, measured, so the dock
 * gives way as the composer grows with its text, attachments or queued messages, and a strip of
 * messages above it tall enough to read. When the column is too short for all three, the dock
 * gives way first, down to its row of tabs; then the strip; the composer never does. On a touch
 * screen the dock keeps a minimum in which a finger finds a row to press, and the strip gives way,
 * then the notices over the message box: a phone's panel is what the user has just opened. The explicit fullscreen control can cover it.
 * An open find bar takes its line from the strip, so the dock's edge stays where it is.
 */
import { LAUNCHER_BODY_MIN_HEIGHT } from "./launcher-geometry";

/** The share of the chat page column the stored height ratio may reach. */
export const DOCK_RATIO_MAX = 0.85;
/** The bottom dock's own minimum height (px), kept until the conversation needs the room. */
export const DOCK_MIN_HEIGHT_PX = 140;
/**
 * The same under a finger (px), where the conversation and its message box have as much without it:
 * over its first file the Files panel has the tabs, the folder and the search field, 131 px of them.
 */
export const DOCK_TOUCH_MIN_HEIGHT_PX = 188;
/**
 * The dock's row of tabs with its two edges, at the largest text size (px): what is left of a dock
 * that has given way. Its tabs, its full screen and its close stay in reach.
 */
export const DOCK_BAR_HEIGHT_PX = 46;
/**
 * The least height the message list keeps above the composer while the bottom dock is docked
 * (px): some five lines clear of the fade at both ends. The floating controls riding the list fit
 * inside it with room to spare (LAUNCHER_BODY_MIN_HEIGHT, the launcher ball with its caption, is
 * the tallest of them).
 */
export const CONVERSATION_MIN_HEIGHT_PX = 180;

/** The measurements the bottom dock's height is decided from (px). */
export interface BottomDockSpace {
  /** The chat page column ([data-dock-host]): the basis of the stored ratio. */
  host: number;
  /**
   * The part of the column below the toolbar ([data-dock-bottom-area]), which the conversation row and
   * the dock share. It does not change with the dock's height.
   */
  area: number;
  /** What an open find bar adds to the toolbar's height, and so is missing in the area. */
  find?: number;
  /** The composer's height: the part of the row the docked dock never covers. */
  composer: number;
  /** Whether a finger is what points here (`pointer: coarse`). */
  touch: boolean;
}

/**
 * What the dock keeps for itself (px), of an area that it shares with the conversation. The area is
 * taken without an open find bar, which moves nothing.
 */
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

/**
 * The tallest the bottom dock is drawn while docked (px): what the area leaves once the composer
 * and the message strip have their room, never less than the dock's row of tabs (its minimum, for
 * a finger) while the composer leaves that much, and never more than the ratio's ceiling. The
 * boundary drag stops here.
 */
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
 * The same height as the CSS of the dock's box, whose 100% is the area. It follows a window that
 * changes its height in the area's own layout, without the dock's motion and without waiting for a
 * measurement; the text itself changes only with the ratio, the composer and the toolbar.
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
 * null for what has all it asks for. The text gives way first, down to one line: it scrolls, and
 * Send, the row under the box and the notices stay in view. Then the foot takes what the dock's
 * minimum held back, down to the dock's row of tabs (its minimum, for a finger). Past that the foot
 * scrolls. In a very short column it keeps half of it, even when that means a shorter dock.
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
