/**
 * An app window's title bar (the main window's, and a New Window's): the system's is hidden on every platform, and there is no band
 * across the window's top. The Web App's top row is the window's: the sidebar's top row holds the
 * traffic lights' inset, the sidebar toggle and back and forward, and the content pane's header
 * beside it drags the window. Pure — no Electron imports — so it unit-tests under plain vitest,
 * and the preload (preload.ts) bundles it.
 *
 * - macOS keeps the traffic lights (`hiddenInset`), placed in the page's top row: on the row's
 *   default centre here (`trafficLightPosition`) or where a page last had it, then wherever the
 *   page says the row's centre is once it has laid it out (window-material.ts), since the row's
 *   height follows the theme pack, the text size and the zoom. `titleBarOverlay` turns on the
 *   Window Controls Overlay, whose `titlebar-area-*` CSS environment variables tell an older
 *   server's page how much of the row the lights take.
 * - Windows and Linux keep no system control at all (`hidden`, with no overlay): the page draws
 *   minimize, maximize and close itself at the right end of its top row and drives them through
 *   the window-controls bridge (preload.ts). Windows 11's snap layouts, which open from the
 *   system's own maximize button, go with that button; Win+Z still opens them.
 *
 * The Web App says that it lays its top row out itself with `data-window-controls` on its root
 * element. A page that does not — an older server's Web App, which attach mode can load, or any
 * page that is not the Web App — gets the fallback band below, so the window can always be
 * dragged, minimized and closed.
 */

/** The fallback band's height in CSS pixels, for a page that lays out no top row of its own. */
export const TITLE_BAR_HEIGHT = 36;

/**
 * Where the buttons of the page's top row are centred before any page has said otherwise, in Frost,
 * the theme a browser starts in, at its text size (a spacing unit of 4.48px): on the line of a pane
 * header of 12 units, below the window edge's gap of 2. Half the row's
 * height would put the lights above it, and they would drop as the first page loads.
 */
const DEFAULT_ROW_CENTER = 35.84;

/** The traffic lights' left edge, in points from the window's left, whatever the page's zoom. */
export const TRAFFIC_LIGHT_X = 16;

/**
 * Half the traffic lights' height: macOS positions the buttons by their top edge, and they are
 * 14px tall, so a row centred at `y` puts their top at `y - 7`.
 */
const TRAFFIC_LIGHT_HALF = 7;

/** Where the traffic lights go for a top row centred `centerY` points from the window's top. */
export function trafficLightPosition(centerY: number): { x: number; y: number } {
  return { x: TRAFFIC_LIGHT_X, y: Math.max(0, Math.round(centerY - TRAFFIC_LIGHT_HALF)) };
}

/** The constructor options that replace the system title bar on an app window. */
export type TitleBarWindowOptions =
  | {
      titleBarStyle: "hiddenInset";
      titleBarOverlay: true;
      trafficLightPosition: { x: number; y: number };
    }
  | { titleBarStyle: "hidden" };

export function titleBarWindowOptions(
  platform: NodeJS.Platform,
  /** Where a page last had the row's centre, so that the lights don't move as this one loads. */
  rowCenter = DEFAULT_ROW_CENTER,
): TitleBarWindowOptions {
  if (platform === "darwin") {
    return {
      titleBarStyle: "hiddenInset",
      // Never with a height of its own: Electron 43 then moves the lights three points for each one
      // they are asked to move, until the window is next resized.
      titleBarOverlay: true,
      trafficLightPosition: trafficLightPosition(rowCenter),
    };
  }
  return { titleBarStyle: "hidden" };
}

/**
 * On the preload's command line in a window opened by New Window, which leaves the main window's
 * alone its downloads bridge (preload.ts).
 */
export const SECOND_WINDOW_ARGUMENT = "--penguin-second-window";

/** What a window control does, as the bridge and the fallback band's buttons name it. */
export type WindowControlAction = "minimize" | "toggleMaximize" | "close";

/** One of the fallback band's buttons: its action, its accessible name and its 10×10 glyph. */
export interface FallbackBandButton {
  action: WindowControlAction;
  label: string;
  path: string;
}

/** The band the shell gives a page that lays out none of its own. */
export interface FallbackBand {
  /** The stylesheet inserted into every page an app window loads. */
  css: string;
  /** The window buttons at the band's right end, in order; none where the system draws its own. */
  buttons: readonly FallbackBandButton[];
}

/** The attribute on the fallback band's element, which the preload appends to every page. */
export const FALLBACK_BAND_ATTRIBUTE = "data-penguin-window-band";

/**
 * The fallback band for a platform. Its element is in every page, hidden; the stylesheet shows it,
 * and moves the body down by the band's height, only while the root element lacks
 * `data-window-controls` — so it gives way the moment the Web App lays out its own top row.
 *
 * On macOS a page that declares `data-titlebar-area` is left alone as well: that is how a Web App
 * older than this shell says it reserves the Window Controls Overlay's band, and the overlay is
 * still there on macOS. Windows and Linux no longer have one, so the same page needs the fallback.
 */
export function fallbackBand(platform: NodeJS.Platform): FallbackBand {
  const root =
    platform === "darwin"
      ? ":root:not([data-window-controls]):not([data-titlebar-area])"
      : ":root:not([data-window-controls])";
  const band = `[${FALLBACK_BAND_ATTRIBUTE}]`;
  const height = `${TITLE_BAR_HEIGHT}px`;
  const css = `
${band} {
  display: none;
}
${root} body {
  box-sizing: border-box;
  padding-top: ${height};
}
${root} > ${band} {
  display: flex;
  justify-content: flex-end;
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: ${height};
  z-index: 2147483647;
  -webkit-app-region: drag;
  app-region: drag;
}
${band} > button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: CanvasText;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
${band} > button:hover {
  background: rgb(128 128 128 / 0.2);
}
${band} > button[data-action="close"]:hover {
  background: #c42b1c;
  color: #fff;
}
${band} > button > svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1;
}
`;
  const buttons: FallbackBandButton[] =
    platform === "darwin"
      ? []
      : [
          { action: "minimize", label: "Minimize", path: "M0 5.5h10" },
          { action: "toggleMaximize", label: "Maximize", path: "M.5.5h9v9h-9z" },
          { action: "close", label: "Close", path: "M0 0l10 10M10 0 0 10" },
        ];
  return { css, buttons };
}
