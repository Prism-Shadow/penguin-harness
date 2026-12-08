/**
 * Every app entry's mark — its colour of the app icon palette and, where the entry brings no glyph
 * of its own, its glyph — in one table, so every surface that shows an app entry draws the same
 * app the same way: the App Center's tiles, the sidebar's app rows, a dock's tab strip, "+" menu
 * and start page, the floating launcher's fan, the system Agent's app list, an Agent's
 * workbenches. Each surface draws the mark on the one app tile (the UI package's `AppTileIcon`).
 *
 * An entry is named by its app id (`appIdOf`): a session tool by its dock panel's kind (the App
 * Center's Terminal tile, `session-tools-terminal`, is the dock's `terminal`), a system app by its
 * page key, an installed workbench by `<plugin>/<workbench id>`, the plugin being the short name
 * that installed it. The table assigns the apps we ship their hue by what they are — a terminal
 * graphite, a browser blue, a schedule red — with neighbours on one surface kept apart; an app
 * the table does not name, a third party's or one an Agent wrote, takes `hashedAppHue` of its id,
 * a stable pick of the same palette.
 *
 * The glyphs here are for the workbenches our plugins ship: their own icons are coloured (the
 * landing page draws them as they are, and copies installed earlier keep them on disk), and a
 * coloured icon gives way to a glyph on the tile, so without one each would fall back to the
 * generic app window. A session tool and a system app bring their glyph from their contribution.
 */
import { ICONS, hashedAppHue, type AppHue } from "@prismshadow/penguin-ui";

/** An app entry's mark: its hue, and the glyph it is drawn with when it brings none. */
export interface AppMark {
  hue: AppHue;
  glyph?: string;
}

const MARKS: ReadonlyMap<string, AppMark> = new Map<string, AppMark>([
  // The session tools, in the dock's order: the launcher's fan and the "+" menu list them so.
  ["app-center", { hue: "indigo" }],
  ["agents", { hue: "purple" }],
  ["terminal", { hue: "graphite" }],
  ["workspace", { hue: "cyan" }],
  ["memory", { hue: "amber" }],
  ["trace", { hue: "teal" }],
  ["messaging", { hue: "green" }],
  ["schedules", { hue: "red" }],
  ["builtin-browser", { hue: "blue" }],
  // The system apps, in the App Center's order (the Terminal and Browser tiles fall among them).
  ["models", { hue: "purple" }],
  ["plugins", { hue: "indigo" }],
  ["machines", { hue: "cyan" }],
  ["usage", { hue: "green" }],
  ["tasks", { hue: "teal" }],
  // The workbenches our plugins ship.
  ["use-bento-slides/slides", { hue: "orange", glyph: ICONS.monitor }],
  ["multimodal-tools/images", { hue: "pink", glyph: ICONS.image }],
  ["penguin-support/support", { hue: "green", glyph: ICONS.helpCircle }],
  ["rsi-workbench/benchmark", { hue: "amber", glyph: ICONS.gauge }],
]);

/** The App Center key of a session tool's tile (`sessionWorkbenchAppKey`) before its kind. */
const SESSION_TOOL_PREFIX = "session-tools-";

/** An app entry's mark by its app id: the table's, else a hue picked from the id. */
export function appMarkOf(appId: string): AppMark {
  return MARKS.get(appId) ?? { hue: hashedAppHue(appId) };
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
