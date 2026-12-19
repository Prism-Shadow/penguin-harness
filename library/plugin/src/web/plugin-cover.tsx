/**
 * Market cards use the small rendition of a designated screenshot or the plugin's own icon.
 * The full package name keeps another scope's plugin from claiming our built-in artwork.
 */
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { Cover, pluginArtOf } from "@prismshadow/penguin-ui";
import type { PluginRow } from "./plugin-groups";
import { marketIcons, rowPackage } from "./plugin-market";

export function PluginCover({
  row,
  art = null,
}: {
  row: PluginRow;
  /** The curation's art for the row's package: its screenshot cover, its raster icon. */
  art?: PluginArt | null;
}) {
  const shot = art?.coverShot;
  return (
    <Cover
      art={pluginArtOf(rowPackage(row) ?? row.name)}
      {...marketIcons(row, art)}
      shot={shot ? { src: shot.thumbUrl ?? shot.url } : null}
    />
  );
}
