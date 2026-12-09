/**
 * Every app entry's mark — its glyph, its tile of the app icon palette and its mark's colour — in
 * one table, so every surface that shows an app entry draws the same app with the same glyph. The
 * App Center (its tiles, folder previews and the settings rows that list an Agent's apps like it)
 * draws the glyph on the app's tile (the UI package's `AppTileIcon`), and the sidebar's app rows
 * on a small disc of the same material (`AppFaviconIcon`); every other surface — a dock's tabs,
 * "+" menu and start page, the floating launcher's fan — draws the same glyph bare, in the text
 * colour (`AppGlyphIcon`).
 *
 * An entry is named by its app id (`appIdOf`): a session tool by its dock panel's kind (the App
 * Center's Terminal tile, `session-tools-terminal`, is the dock's `terminal`), a system app by its
 * page key, an installed workbench by `<plugin>/<workbench id>`, the plugin being the short name
 * that installed it.
 *
 * The table follows a phone launcher's calm set: most apps sit on a light neutral tile (white or
 * silver) with the glyph in one ink, so the colour is in the mark; the two "machine room" apps —
 * the terminal and the model library — sit on graphite with a white glyph; and only three of the
 * most used wear a saturated tile with a white glyph, one per accent hue: the browser blue, the
 * plugin market green and memory amber. Red is an ink only, for the schedule's alarm. Neighbours
 * on one surface differ in tile or ink. An app the table does not name — a third party's, one an
 * Agent wrote — wears the default app's white tile with a blue glyph, the same for all of them.
 *
 * The glyphs here are for the workbenches our plugins ship: their own icons are coloured (the
 * landing page draws them as they are, and copies installed earlier keep them on disk), and a
 * coloured icon gives way to a glyph, so without one each would fall back to the default app
 * icon. A session tool and a system app bring their glyph from their contribution.
 */
import {
  DEFAULT_APP_GLYPH,
  DEFAULT_APP_HUE,
  DEFAULT_APP_INK,
  ICONS,
  type AppHue,
  type AppInk,
} from "@prismshadow/penguin-ui";

/** An app entry's mark: its tile, its glyph's colour on a light tile, and its glyph if it brings none. */
export interface AppMark {
  hue: AppHue;
  ink: AppInk;
  glyph?: string;
}

const MARKS: ReadonlyMap<string, AppMark> = new Map<string, AppMark>([
  // The session tools, in the dock's order: the launcher's fan and the "+" menu list them so.
  ["app-center", { hue: "white", ink: "blue" }],
  ["agents", { hue: "silver", ink: "blue" }],
  ["terminal", { hue: "graphite", ink: "graphite" }],
  ["workspace", { hue: "white", ink: "blue" }],
  ["memory", { hue: "amber", ink: "amber" }],
  ["trace", { hue: "silver", ink: "graphite" }],
  ["messaging", { hue: "white", ink: "green" }],
  ["schedules", { hue: "white", ink: "red" }],
  ["builtin-browser", { hue: "blue", ink: "blue" }],
  // The system apps, in the App Center's order (the Terminal and Browser tiles fall among them).
  ["models", { hue: "graphite", ink: "graphite" }],
  ["plugins", { hue: "green", ink: "green" }],
  ["machines", { hue: "silver", ink: "blue" }],
  ["usage", { hue: "white", ink: "green" }],
  ["tasks", { hue: "silver", ink: "amber" }],
  // The workbenches our plugins ship.
  ["use-bento-slides/slides", { hue: "white", ink: "amber", glyph: ICONS.monitor }],
  ["multimodal-tools/images", { hue: "silver", ink: "blue", glyph: ICONS.image }],
  ["penguin-support/support", { hue: "white", ink: "green", glyph: ICONS.helpCircle }],
  ["rsi-workbench/benchmark", { hue: "silver", ink: "amber", glyph: ICONS.gauge }],
]);

/** The mark of an app nobody assigned one: the default app's tile and ink. */
const DEFAULT_MARK: AppMark = { hue: DEFAULT_APP_HUE, ink: DEFAULT_APP_INK };

/** The App Center key of a session tool's tile (`sessionWorkbenchAppKey`) before its kind. */
const SESSION_TOOL_PREFIX = "session-tools-";

/** An app entry's mark by its app id: the table's, else the default app's. */
export function appMarkOf(appId: string): AppMark {
  return MARKS.get(appId) ?? DEFAULT_MARK;
}

/**
 * The app id of an App Center shortcut (or a row read from one): a system app's page key, a
 * session tool's kind, an installed workbench's `<plugin>/<id>`, else the workbench's id.
 */
export function appIdOf(app: {
  workbenchId: string;
  plugin?: string | undefined;
  system?: unknown;
}): string {
  if (app.system !== undefined) {
    return app.workbenchId.startsWith(SESSION_TOOL_PREFIX)
      ? app.workbenchId.slice(SESSION_TOOL_PREFIX.length)
      : app.workbenchId;
  }
  return app.plugin === undefined ? app.workbenchId : `${app.plugin}/${app.workbenchId}`;
}

/**
 * The glyph an app entry is drawn with, tiled or bare, when it brings no monochrome image of its
 * own: a system app's page glyph, else its mapped glyph, else the default app icon — never a
 * letter of its name.
 */
export function appGlyphOf(app: {
  workbenchId: string;
  plugin?: string | undefined;
  system?: { glyph: string } | undefined;
}): string {
  return app.system?.glyph ?? appMarkOf(appIdOf(app)).glyph ?? DEFAULT_APP_GLYPH;
}
