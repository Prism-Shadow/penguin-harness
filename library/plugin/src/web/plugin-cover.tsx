/**
 * A plugin's cover, wherever one is drawn: a market card, the detail's hero (the UI package's
 * `Cover`). A plugin whose curation opts into a screenshot cover (`art.coverShot`, one of its own
 * screenshots) wears that screenshot, its small rendition on a card and its full one on the
 * detail. Otherwise the cover shares the list's icon sources and resolves built-in
 * artwork by full package name, so another scope cannot claim it.
 */
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { Cover, pluginArtOf, type ShowcaseTileWrapper } from "@prismshadow/penguin-ui";
import type { PluginRow } from "./plugin-groups";
import { marketIcons, rowPackage } from "./plugin-market";

export function PluginCover({
  row,
  wrapTile,
  art = null,
  rendition = "thumb",
  eager = false,
}: {
  row: PluginRow;
  /** Show the icon instead of a screenshot while it carries the install progress. */
  wrapTile?: ShowcaseTileWrapper | undefined;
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
    <Cover
      wrapTile={wrapTile}
      art={pluginArtOf(rowPackage(row) ?? row.name)}
      {...marketIcons(row, art)}
      shot={src === undefined ? null : { src, eager }}
    />
  );
}
