/**
 * A plugin's icon, the one every place draws: the market, an Agent's plugins, the pick lists, the
 * chips that name the plugin a part came from, and Settings. It is the kit's `AppIcon`, as the App
 * Center draws apps, at the size the place needs. What it wears, first that applies:
 *
 * - ours: upstream main's crafted drawing, by package name;
 * - another's full-colour picture (`colorIcon`), else its raster `icon`, filling the tile;
 * - another's monochrome `icon`, white on a tile its name picks;
 * - the default app icon, for a plugin with no picture and one whose picture does not load.
 *
 * A plugin the library lists is passed as it is. `package` is its npm name (`@acme/notes`); a short
 * name there is read as one of ours, so pass the package whenever it is known.
 */
import {
  useMemo,
  useState,
  type ComponentProps,
  type ComponentType,
  type CSSProperties,
} from "react";
import type { IconRef } from "@prismshadow/penguin-server/api";
import { AppIcon } from "@prismshadow/penguin-kit";
import { markHueOf } from "../../lib/app-mark-hue";

/** A URL as a CSS `url()`: a quote, a backslash or a line break in it is escaped. */
function cssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
}

/**
 * A monochrome SVG the server serves, as a glyph in the text colour, for the kit's `AppIcon`: a
 * mask, so nothing of it enters the page as markup. One component per URL, so a re-render never
 * remounts it. Undefined without a URL, and for a picture that does not load, so the caller draws
 * what it draws without one.
 */
export function useImageMark(
  url: string | undefined,
): ComponentType<ComponentProps<"svg">> | undefined {
  // Keyed by URL: a new icon (a new revision) is tried afresh.
  const [failed, setFailed] = useState<string>();
  const mark = useMemo(
    () =>
      url === undefined
        ? undefined
        : ({ className }: ComponentProps<"svg">) => {
            const mask = cssUrl(url);
            return (
              <span
                className={className}
                style={{
                  background: "currentColor",
                  mask: `${mask} center / contain no-repeat`,
                  WebkitMask: `${mask} center / contain no-repeat`,
                }}
              >
                {/* A mask that fails to load says nothing; this request for the same image does. */}
                <img src={url} alt="" hidden onError={() => setFailed(url)} />
              </span>
            );
          },
    [url],
  );
  return failed === url ? undefined : mark;
}

export interface PluginIconSource {
  package: string;
  icon?: IconRef | null | undefined;
  colorIcon?: IconRef | null | undefined;
}

export function PluginIcon({
  plugin: { package: name, icon, colorIcon },
  size = 36,
  style,
}: {
  plugin: PluginIconSource;
  /** Box edge in px, or `fill` for all of the plate it stands in, whose size is the theme's. */
  size?: number | "fill";
  style?: CSSProperties;
}) {
  const mark = useImageMark(icon?.tint ? icon.url : undefined);
  // One picture: a failed colour icon does not fall back to the raster one, as a package ships one
  // or the other.
  const image = colorIcon && !colorIcon.tint ? colorIcon.url : icon?.tint ? undefined : icon?.url;
  return (
    <AppIcon
      plugin={name}
      {...(size !== "fill" && { size })}
      {...(image !== undefined && { image })}
      {...(mark !== undefined && { mark, hue: markHueOf(name) })}
      style={size === "fill" ? { width: "100%", height: "100%", ...style } : style}
    />
  );
}
