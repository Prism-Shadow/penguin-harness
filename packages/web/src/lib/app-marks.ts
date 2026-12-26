/**
 * Which drawing an app entry wears, on every surface that shows one: its artwork from the UI
 * package's one registry (`appArtOf`, by app id) and, for the bare form, its line glyph. The App
 * Center (its tiles, folder previews and the settings rows that list an Agent's apps like it)
 * draws the artwork on the app's tile (`AppTileIcon`), and the sidebar's app rows in a small disc
 * (`AppFaviconIcon`); every other surface — a dock's tabs, "+" menu and start page, the floating
 * launcher's fan — draws the line glyph bare, in the text colour (`AppGlyphIcon`).
 *
 * An entry is named by its app id (`appIdOf`): a session tool by its dock panel's kind (the App
 * Center's Terminal tile, `session-tools-terminal`, is the dock's `terminal`), a system app by its
 * page key, an installed workbench by `<plugin>/<workbench id>`, the plugin being the short name
 * that installed it. An app the registry does not draw — a third party's, one an Agent wrote —
 * wears the default app icon, the same for all of them.
 */
import { DEFAULT_APP_GLYPH, appArtOf, type AppArt } from "@prismshadow/penguin-ui";

/** The App Center key of a session tool's tile (`sessionWorkbenchAppKey`) before its kind. */
const SESSION_TOOL_PREFIX = "session-tools-";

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
 * An app entry's artwork, or undefined for an app the registry does not draw — whose surface then
 * draws its own monochrome image, if it brings one, else the default app icon.
 */
export function appArtOfEntry(app: {
  workbenchId: string;
  plugin?: string | undefined;
  system?: unknown;
}): AppArt | undefined {
  return appArtOf(appIdOf(app));
}

/**
 * The line glyph an app entry is drawn with bare, when it brings no monochrome image of its own:
 * a system app's page glyph, else its artwork's, else the default app icon's — never a letter of
 * its name.
 */
export function appGlyphOf(app: {
  workbenchId: string;
  plugin?: string | undefined;
  system?: { glyph: string } | undefined;
}): string {
  return app.system?.glyph ?? appArtOfEntry(app)?.glyph ?? DEFAULT_APP_GLYPH;
}
