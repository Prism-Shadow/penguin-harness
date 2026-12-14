import * as React from "react"
import {
  AppWindowIcon,
  BlocksIcon,
  BoxIcon,
  GlobeIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  PanelsTopLeftIcon,
  PuzzleIcon,
  ShapesIcon,
} from "lucide-react"
import { cn } from "../lib/utils"

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

/** The default app drawings. `seed` picks one, so neighbours in a grid differ. */
const APP_GLYPHS: readonly Glyph[] = [
  AppWindowIcon,
  LayoutGridIcon,
  BlocksIcon,
  ShapesIcon,
  PanelsTopLeftIcon,
  LayersIcon,
  PuzzleIcon,
  LayoutDashboardIcon,
]

/** The tile tints, as hue angles. `seed` picks one, independently of the drawing. */
const APP_HUES = [25, 70, 150, 195, 250, 295, 345] as const

const KIND_GLYPH: Record<"provider" | "site", Glyph> = { provider: BoxIcon, site: GlobeIcon }

/**
 * FNV-1a with a final mix: the same id always gets the same icon, and ids that share a prefix
 * (`wb_…`) still spread over the drawings and tints.
 */
function hash(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

type EntityIconKind = "app" | "provider" | "site"

/**
 * The default icon of a thing that has none of its own: an app or workbench, a model provider, a
 * website. It draws a glyph on a square tile, never a letter from the name. An app with a `seed`
 * (its id) gets one of a few drawings on a tinted tile, stable for that id. The tile is 32px;
 * size it with a `size-*` class or `style`, and the glyph follows at 55% of the tile. Children
 * replace the glyph (the thing's own image, once it has one).
 */
function EntityIcon({
  kind = "app",
  seed,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  kind?: EntityIconKind
  seed?: string
}) {
  const pick = kind === "app" && seed !== undefined ? hash(seed) : undefined
  const Glyph =
    kind === "app" ? APP_GLYPHS[pick === undefined ? 0 : pick % APP_GLYPHS.length]! : KIND_GLYPH[kind]
  const hue = pick === undefined ? undefined : APP_HUES[(pick >>> 8) % APP_HUES.length]
  return (
    <span
      data-slot="entity-icon"
      data-kind={kind}
      data-tinted={hue === undefined ? undefined : ""}
      aria-hidden="true"
      className={cn("pk-entity-icon flex shrink-0 items-center justify-center overflow-hidden", className)}
      style={hue === undefined ? style : ({ "--pk-entity-hue": hue, ...style } as React.CSSProperties)}
      {...props}
    >
      {children ?? <Glyph data-slot="entity-icon-glyph" className="pk-entity-icon-glyph shrink-0" />}
    </span>
  )
}

export { EntityIcon, type EntityIconKind }
