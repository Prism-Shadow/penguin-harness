/**
 * The pieces of a workbench's row (the Plugins tab's Workbenches sub-page, agent-workbenches.tsx)
 * that say what they do: the workbench's mark, its switches with their words beside them, and the
 * "More" menu in its file details.
 *
 * - The mark is the app's tile (lib/app-marks.ts): the artwork of a workbench we ship; else the
 *   colour icon its App Center declaration names, else its plugin's, filling the tile; else the
 *   workbench's own App Center icon when its manifest names a monochrome one that reads clean
 *   (drawn in white on a saturated tile), else its plugin's, else the default app icon.
 * - The Enable label toggles its switch. "More" offers reload, version history, export and removal.
 */
import {
  appArtOfEntry,
  appIdOf,
} from "@prismshadow/penguin-library-workbench/web/app-center/app-marks";
import type { ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { AppTileIcon } from "@prismshadow/penguin-ui";

/** Edge of the row's mark, in px: the tile every settings row leads with. */
const MARK_PX = 36;

/**
 * The row's mark: the app's tile (`AppTileIcon`), as the App Center draws it — the artwork of a
 * workbench we ship; else the declared colour icon, else the plugin's, filling the tile; else the
 * declared App Center icon, else the plugin's icon, when it is a monochrome SVG; else (and when
 * that image fails to load) the default app icon. A coloured or raster `icon` is not drawn on the
 * tile: only a colour icon is.
 */
export function WorkbenchMark({
  workbench,
  plugin,
  pluginIcon,
  pluginColorIcon,
}: {
  workbench: WorkbenchInfo;
  /** The plugin the workbench came from, by its name: with the id, it names the app's mark. */
  plugin?: string | undefined;
  /** The icon of the plugin the workbench came from, when it came from one. */
  pluginIcon?: IconRef | undefined;
  /** That plugin's full-colour icon, when it has one. */
  pluginColorIcon?: IconRef | undefined;
}) {
  const { icon } = workbench;
  const image = icon?.tint ? icon : pluginIcon?.tint ? pluginIcon : null;
  const entry = { plugin, workbenchId: workbench.id };
  return (
    <AppTileIcon
      appId={appIdOf(entry)}
      art={appArtOfEntry(entry)}
      image={image}
      colorImage={workbench.colorIcon ?? pluginColorIcon ?? null}
      size={MARK_PX}
    />
  );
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
