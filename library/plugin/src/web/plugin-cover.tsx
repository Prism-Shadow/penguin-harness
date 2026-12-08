/**
 * A plugin's cover, wherever one is drawn: a market card, the detail's hero. By default every
 * plugin wears the same calm cover (the UI package's `Cover`): the theme's one field with the
 * plugin's icon on a tile in the middle — its package's own icon, else the raster icon the
 * market's curation names for an index entry (plugin-market.ts `marketIcon`), else the plugin
 * glyph (2026-12-08). A plugin whose curation opts into a screenshot cover (`art.coverShot`, one
 * of its own screenshots) wears that screenshot instead, its small rendition on a card and its
 * full one on the detail; one that does not load gives way to the icon tile.
 */
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { Cover } from "@prismshadow/penguin-ui";
import type { PluginRow } from "./plugin-groups";
import { marketIcon } from "./plugin-market";

export function PluginCover({
  row,
  art = null,
  rendition = "thumb",
  eager = false,
}: {
  row: PluginRow;
  /** The curation's art for the row's package: its screenshot cover, its raster icon. */
  art?: PluginArt | null;
  /** Which rendition of a screenshot cover: a card's small one, or the detail's full one. */
  rendition?: "thumb" | "full";
  /** Load a screenshot cover at once (the detail's hero) rather than lazily. */
  eager?: boolean;
}) {
  const shot = art?.coverShot;
  const src =
    shot === undefined ? undefined : rendition === "full" ? shot.url : (shot.thumbUrl ?? shot.url);
  return (
    <Cover icon={marketIcon(row, art) ?? null} shot={src === undefined ? null : { src, eager }} />
  );
}
