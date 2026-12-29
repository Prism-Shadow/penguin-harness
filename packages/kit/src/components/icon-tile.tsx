import * as React from "react"
import { BRAND_GROUND } from "../lib/brand-ground"
import type { Colored } from "../lib/kind-color"
import { cn } from "../lib/utils"

/**
 * The small square an icon or a mark stands on, before the name it belongs to, which carries the
 * meaning: the tile is hidden from a screen reader. `size` is its edge in px at the default text size;
 * the icon in it is half as large unless it brings a size. `muted` is the plain one, `dashed` holds the place of
 * something not chosen yet, `color` tells kinds apart, and `brand` is the ground under a maker's monochrome mark, with the
 * corner of an app icon. An app or a plugin has its own picture: AppIcon.
 */
function IconTile({
  size = 36,
  color,
  variant = "muted",
  className,
  style,
  ...props
}: Colored<React.ComponentProps<"span">> & { size?: number; variant?: "muted" | "dashed" | "brand" }) {
  return (
    <span
      aria-hidden
      data-slot="icon-tile"
      data-color={color}
      className={cn(
        "inline-flex size-(--icon-tile) shrink-0 items-center justify-center [&_svg:not([class*='size-'])]:size-1/2",
        variant === "muted" && (size < 28 ? "rounded-sm" : "rounded-lg"),
        variant === "muted" && (color ? "pk-icon-tile" : "bg-muted text-foreground"),
        variant === "dashed" && "rounded-md border border-dashed text-muted-foreground",
        variant === "brand" && BRAND_GROUND,
        className
      )}
      style={{ "--icon-tile": `${size / 16}rem`, ...style } as React.CSSProperties}
      {...props}
    />
  )
}

export { IconTile }
