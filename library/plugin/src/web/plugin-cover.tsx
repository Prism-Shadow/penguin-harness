/**
 * A plugin's cover, wherever one is drawn: a market card, the detail's hero. Every plugin wears
 * the same calm cover (the UI package's `Cover`): the theme's one field with the plugin's icon on
 * a tile in the middle — its package's own icon, else the raster icon the market's curation names
 * for an index entry (plugin-market.ts `marketIcon`), else the plugin glyph. The curation's
 * authored cover picture is not drawn: one look for every plugin, built-in or third-party, in
 * every theme (2026-12-08). Its screenshots still show in the detail's gallery.
 */
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { Cover } from "@prismshadow/penguin-ui";
import type { PluginRow } from "./plugin-groups";
import { marketIcon } from "./plugin-market";

export function PluginCover({
  row,
  art = null,
}: {
  row: PluginRow;
  /** The curation's art for the row's package: its raster icon, for a package not on this server. */
  art?: PluginArt | null;
  /** Kept for callers; every cover is drawn the same at any size. */
  rendition?: "thumb" | "full";
  /** Kept for callers; the cover loads no picture of its own. */
  eager?: boolean;
}) {
  return <Cover icon={marketIcon(row, art) ?? null} />;
}
