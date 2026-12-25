import type { CSSProperties } from "react";
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { PluginIcon } from "@prismshadow/penguin-web/internal";
import type { PluginRow } from "./plugin-groups";
import { marketIcons, rowPackage } from "./plugin-market";

/** A plugin's icon in a row, a guide or an install flow: the one `PluginIcon`, from a market row. */
export function PluginTile({
  row,
  art = null,
  size = 36,
  style,
}: {
  row: PluginRow;
  /** The curation's art for the row's package: the raster icon a remote row borrows. */
  art?: PluginArt | null;
  /** Box edge in px. */
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <PluginIcon
      plugin={{ package: rowPackage(row) ?? row.name, ...marketIcons(row, art) }}
      size={size}
      {...(style !== undefined && { style })}
    />
  );
}
