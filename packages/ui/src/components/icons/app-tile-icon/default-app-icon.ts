/**
 * The default app icon: what an app is drawn as when it brings no glyph of its own — a third
 * party's workbench, one an Agent wrote, a plugin's app whose own icon is a coloured picture — the
 * way a phone's launcher draws an app without an icon as its one generic mark rather than as a
 * letter. It is a glyph (`ICONS.blocks`, on the registry's grid and stroke like every other app's
 * glyph), so it takes each surface's form like any app's: on the App Center's tile, in the
 * sidebar's round mark, bare in a dock, its "+" menu and the floating launcher. Its tile is the
 * neutral white one with the mark in the accent blue, the same for every such app.
 *
 * No surface draws a letter monogram for an app, an Agent, a person or anything else: each kind
 * has its default glyph, and this is the app's.
 */
import { ICONS } from "../icons";
import type { AppHue, AppInk } from "../../../tokens";

/** The glyph of an app that brings none of its own. */
export const DEFAULT_APP_GLYPH = ICONS.blocks;

/** The tile of an app nobody assigned one: the neutral white tile. */
export const DEFAULT_APP_HUE: AppHue = "white";

/** The mark's colour on that tile: the accent blue. */
export const DEFAULT_APP_INK: AppInk = "blue";
