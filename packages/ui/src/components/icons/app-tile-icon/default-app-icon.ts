/**
 * The default app icon: what an app is drawn as when it brings no artwork of its own — a third
 * party's workbench, one an Agent wrote, a plugin the registry does not draw — the way a phone's
 * launcher draws an app without an icon as its one generic mark rather than as a letter. It is an
 * artwork like every app's (`DEFAULT_APP_ART`: the blank icon's template on the white tile),
 * so it takes each surface's form like any app's: on the App Center's tile, in the sidebar's
 * round mark, and as its line glyph (`ICONS.appTemplate`) bare in a dock, its "+" menu and the
 * floating launcher.
 *
 * No surface draws a letter monogram for an app, an Agent, a person or anything else: each kind
 * has its default glyph, and this is the app's.
 */
import { DEFAULT_APP_ART } from "./app-art-apps";
import type { AppHue } from "./app-art-palette";

export { DEFAULT_APP_ART };

/** The line glyph of an app that brings none of its own, for the bare form. */
export const DEFAULT_APP_GLYPH = DEFAULT_APP_ART.glyph!;

/** The tile of an app nobody drew: the white tile. */
export const DEFAULT_APP_HUE: AppHue = DEFAULT_APP_ART.tile;
