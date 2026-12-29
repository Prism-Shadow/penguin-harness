/**
 * A dock tool's icon, wherever the dock draws one: the kit's `AppIcon` by the panel's kind, which
 * is the tool's app id. One without a drawing (a plugin's) has its own glyph on a tile, an unknown
 * one the default app icon.
 */
import type { ComponentType } from "react";
import { APP_ICON_FILES, AppIcon } from "@prismshadow/penguin-kit";
import { markHueOf } from "@prismshadow/penguin-web/internal";

import { useImagesRead } from "../images-read";

/** The edge a menu row's icon has, in px. */
export const MENU_ICON_PX = 20;

/** Reads the drawings a menu of these tools will show before it opens (images-read.ts). */
export function useMenuIconsRead(ids: readonly string[]): void {
  useImagesRead(ids.flatMap((id) => APP_ICON_FILES[id.replace("/", "--")] ?? []));
}

export function ToolIcon({
  id,
  icon,
  size = MENU_ICON_PX,
}: {
  id: string;
  /** The tool's line glyph; absent while its plugin has not loaded. */
  icon?: ComponentType | undefined;
  size?: number;
}) {
  return <AppIcon app={id} size={size} {...(icon && { mark: icon, hue: markHueOf(id) })} />;
}
