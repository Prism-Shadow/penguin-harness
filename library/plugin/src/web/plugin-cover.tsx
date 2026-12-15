/**
 * A plugin's cover, wherever one is drawn: a market card, the detail's hero (the UI package's
 * `Cover`). A plugin whose curation opts into a screenshot cover (`art.coverShot`, one of its own
 * screenshots) wears that screenshot, its small rendition on a card and its full one on the
 * detail. Every other plugin wears its app icon large on a field tinted with the icon's hue: ours
 * our full-colour drawing (`pluginArtOf`, by its full package name, so another scope's plugin of
 * the same short name never takes it), a third party's its card's full-colour icon
 * (`rowColorIcon`), else its package's own icon or the raster icon the market's curation names
 * for an index entry (plugin-market.ts `marketIcon`), else the default app icon. A screenshot
 * that does not load gives way to the icon.
 */
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { Cover, pluginArtOf } from "@prismshadow/penguin-ui";
import type { PluginRow } from "./plugin-groups";
import { marketIcon } from "./plugin-market";
import { rowColorIcon } from "./plugin-marks";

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
    <Cover
      art={pluginArtOf(row.library?.package ?? row.module?.specifier ?? row.name)}
      icon={marketIcon(row, art) ?? null}
      colorIcon={rowColorIcon(row) ?? null}
      shot={src === undefined ? null : { src, eager }}
    />
  );
}
