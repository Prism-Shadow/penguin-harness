/**
 * A dock tool's icon, the one every place of the dock draws: the "+" menu's rows, the launcher's
 * menu, the start page's cards and the tabs. It is the kit's `AppIcon` by the tool's id, a dock
 * panel's kind, which is the tool's app id (main's naming: `terminal`, `workspace`,
 * `builtin-browser`, `app-center`): a tool we ship wears its full-colour drawing; one without a
 * drawing (a plugin's panel) its own line glyph in white on a tile its id picks; a tool nothing is
 * known of (a plugin's tab stored before the plugin loads) the default app icon.
 */
import { useMemo, type ComponentType } from "react";
import { AppIcon } from "@prismshadow/penguin-kit";
import { markHueOf } from "@prismshadow/penguin-web/internal";

/** The edge a menu row's icon has, in px. */
export const MENU_ICON_PX = 20;

export function ToolIcon({
  id,
  icon: Glyph,
  size = MENU_ICON_PX,
}: {
  id: string;
  /** The tool's line glyph; absent while its plugin has not loaded. */
  icon?: ComponentType | undefined;
  size?: number;
}) {
  // The glyph fills the tile's mark box whatever size it draws itself at.
  const mark = useMemo(
    () =>
      Glyph &&
      (() => (
        <span className="flex [&_svg]:size-full">
          <Glyph />
        </span>
      )),
    [Glyph],
  );
  return <AppIcon app={id} size={size} {...(mark && { mark, hue: markHueOf(id) })} />;
}
