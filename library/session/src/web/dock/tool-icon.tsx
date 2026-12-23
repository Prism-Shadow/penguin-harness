/**
 * A dock tool's icon, the one every place of the dock draws: the "+" menu's rows, the launcher's
 * menu, the start page's cards and the tabs. It is the kit's `AppIcon` by the tool's id, a dock
 * panel's kind, which is the tool's app id (main's naming: `terminal`, `workspace`,
 * `builtin-browser`, `app-center`): a tool we ship wears its full-colour drawing; one without a
 * drawing (a plugin's panel) its own line glyph in white on a tile its id picks; a tool nothing is
 * known of (a plugin's tab stored before the plugin loads) the default app icon.
 */
import { useEffect, useMemo, type ComponentType } from "react";
import { APP_ICON_FILES, AppIcon } from "@prismshadow/penguin-kit";
import { markHueOf } from "@prismshadow/penguin-web/internal";

/** The edge a menu row's icon has, in px. */
export const MENU_ICON_PX = 20;

/** The menu drawings read so far, by the tool's id, held so that the browser keeps them read. */
const read = new Map<string, HTMLImageElement>();

/**
 * Reads the drawings a menu of these tools will show, one in each idle moment, so the press that
 * first opens it pays for none.
 */
export function useMenuIconsRead(ids: readonly string[]): void {
  const wanted = ids.join("\n");
  useEffect(() => {
    if (typeof requestIdleCallback !== "function") return;
    const left = wanted.split("\n").filter((id) => !read.has(id));
    const next = () => {
      const id = left.shift();
      if (id === undefined) return;
      const file = APP_ICON_FILES[id.replace("/", "--") + "flat"];
      if (file !== undefined) {
        const image = new Image();
        image.src = file[0];
        read.set(id, image);
        void image.decode().catch(() => undefined); // The menu's own image reports it.
      }
      idle = requestIdleCallback(next);
    };
    let idle = requestIdleCallback(next);
    return () => cancelIdleCallback(idle);
  }, [wanted]);
}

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
