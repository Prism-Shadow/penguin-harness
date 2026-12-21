import * as React from "react"
import { AppWindowIcon, BoxIcon, GlobeIcon } from "lucide-react"
import { cn } from "../lib/utils"

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

type EntityIconKind = "app" | "provider" | "site"

const KIND_GLYPH: Record<EntityIconKind, Glyph> = { app: AppWindowIcon, provider: BoxIcon, site: GlobeIcon }

/**
 * The default icon of a thing that has none of its own, a model provider or a website: its kind's
 * glyph on a square tile, never a letter from the name. The tile is 32px; size it with a `size-*`
 * class or `style`, and the glyph follows at 55% of the tile. `icon` replaces the glyph, children
 * the whole drawing. An app or a plugin is an AppIcon.
 */
function EntityIcon({
  kind = "app",
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { kind?: EntityIconKind; icon?: Glyph }) {
  return (
    <span
      data-slot="entity-icon"
      data-kind={kind}
      aria-hidden="true"
      className={cn("pk-entity-icon flex shrink-0 items-center justify-center overflow-hidden", className)}
      {...props}
    >
      {children ??
        React.createElement(icon ?? KIND_GLYPH[kind], {
          "data-slot": "entity-icon-glyph",
          className: "pk-entity-icon-glyph shrink-0",
        } as React.ComponentProps<"svg">)}
    </span>
  )
}

export { EntityIcon, type EntityIconKind }
