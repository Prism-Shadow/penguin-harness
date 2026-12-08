/**
 * The pieces of a workbench's row (the Plugins tab's Workbenches sub-page, agent-workbenches.tsx)
 * that say what they do: the workbench's mark, its switches with their words beside them, and the
 * "More" menu in its file details.
 *
 * - The mark is the app tile: the workbench's own App Center icon when its manifest names a
 *   monochrome one that reads clean (drawn in the tile's ink), else its plugin's, else the
 *   glyph of a workbench we ship (shipped-app-glyphs.ts), else the anvil.
 * - The Enable label toggles its switch. "More" offers reload, version history, export and removal.
 */
import type { ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { AppTileIcon, ICONS } from "@prismshadow/penguin-ui";
import { shippedAppGlyph } from "@prismshadow/penguin-web/internal-hub";

/** Edge of the row's mark, in px: the tile every settings row leads with. */
const MARK_PX = 36;

/**
 * The row's mark: the app tile every app shares (`AppTileIcon`), its mark the declared App Center
 * icon, else the plugin's icon, when it is a monochrome SVG; else (and when that image fails to
 * load) the glyph of a workbench we ship, or the anvil. A coloured or raster icon is not drawn on the monochrome tile.
 */
export function WorkbenchMark({
  workbench,
  plugin,
  pluginIcon,
}: {
  workbench: WorkbenchInfo;
  /** The plugin the workbench came from, by its name: a workbench we ship has its own glyph. */
  plugin?: string | undefined;
  /** The icon of the plugin the workbench came from, when it came from one. */
  pluginIcon?: IconRef | undefined;
}) {
  const { icon } = workbench;
  const image = icon?.tint ? icon : pluginIcon?.tint ? pluginIcon : null;
  const glyph = shippedAppGlyph({ plugin, workbenchId: workbench.id }) ?? ICONS.anvil;
  return <AppTileIcon glyph={glyph} image={image} size={MARK_PX} />;
}

/** A switch with its word beside it, in one `<label>`, so a click on the word flips it too. */
export function LabelledSwitch({
  text,
  disabled,
  children,
}: {
  text: string;
  disabled: boolean;
  /** The switch. */
  children: ReactNode;
}) {
  return (
    <label
      className={`mr-2 flex items-center gap-1.5 text-xs text-fg-muted ${
        disabled ? "cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      {text}
      {children}
    </label>
  );
}
