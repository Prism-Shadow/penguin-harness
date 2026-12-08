/**
 * The marks of the workbenches PenguinHarness itself ships, for the app tile (`AppTileIcon`).
 *
 * An app's own icon is drawn on the tile only when it is a monochrome SVG; a coloured one gives way
 * to a glyph. The workbenches our plugins ship carry coloured icons (the landing page draws them as
 * they are, and copies installed before this change keep them on disk), so without this table they
 * would all fall back to the same app-window glyph and could not be told apart. Each gets a line
 * glyph of the registry instead, keyed by the plugin that installed it (`AppCenterShortcut.plugin`,
 * the short name) and the workbench's id: a third-party app with the same workbench id, or one an
 * Agent wrote, is not ours and keeps the generic fallback.
 */
import { ICONS } from "@prismshadow/penguin-ui";

const SHIPPED: ReadonlyMap<string, string> = new Map([
  ["use-bento-slides/slides", ICONS.monitor],
  ["multimodal-tools/images", ICONS.image],
  ["penguin-support/support", ICONS.helpCircle],
  ["rsi-workbench/benchmark", ICONS.gauge],
]);

/** The registry glyph of a workbench we ship, by its plugin and id; undefined for any other. */
export function shippedAppGlyph(app: {
  plugin?: string | undefined;
  workbenchId: string;
}): string | undefined {
  return app.plugin === undefined ? undefined : SHIPPED.get(`${app.plugin}/${app.workbenchId}`);
}
