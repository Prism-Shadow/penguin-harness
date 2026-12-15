import * as React from "react"
import {
  AppWindowIcon,
  BlocksIcon,
  BoxIcon,
  GlobeIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LayoutPanelLeftIcon,
  PanelsTopLeftIcon,
  ShapesIcon,
} from "lucide-react"
import { cn } from "../lib/utils"

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

/** Draws a Lucide icon by its id, loaded only when a tile asks for one (lib/lucide-by-name.tsx). */
const LucideByName = React.lazy(() => import("../lib/lucide-by-name"))

/**
 * The default app drawings. `seed` picks one, so neighbours in a grid differ. They are all generic
 * windows and blocks: a drawing that names what an app is (a puzzle for plugins, a chart for usage)
 * is left for a chosen `icon`, so a seeded app never borrows another's meaning.
 */
const APP_GLYPHS: readonly Glyph[] = [
  AppWindowIcon,
  LayoutGridIcon,
  BlocksIcon,
  ShapesIcon,
  PanelsTopLeftIcon,
  LayersIcon,
  LayoutPanelLeftIcon,
  LayoutDashboardIcon,
]

/** The tile tints, as hue angles. `seed` picks one, independently of the drawing; `tone` names one. */
const ENTITY_ICON_TONES = {
  red: 25,
  amber: 70,
  green: 150,
  teal: 195,
  blue: 250,
  violet: 295,
  pink: 345,
} as const

/** A named tint of the app tile: one of the seven hues a seeded tile can get. */
type EntityIconTone = keyof typeof ENTITY_ICON_TONES

const APP_HUES = Object.values(ENTITY_ICON_TONES)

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

const GLYPH_PROPS = { "data-slot": "entity-icon-glyph", className: "pk-entity-icon-glyph shrink-0" }

/**
 * The default icon of a thing that has none of its own: an app or workbench, a model provider, a
 * website. It draws a glyph on a square tile, never a letter from the name. An app with a `seed`
 * (its id) gets one of a few drawings on a tinted tile, stable for that id. The tile is 32px;
 * size it with a `size-*` class or `style`, and the glyph follows at 55% of the tile. Children
 * replace the glyph (the thing's own image, once it has one).
 *
 * An app whose drawing is chosen, not seeded (a built-in app, or one whose manifest names a Lucide
 * id), passes a Lucide `icon` and a `tone`: the same tile and glyph scale, so chosen and seeded
 * apps are one family. `icon` and `tone` each override what `seed` would pick. `icon` is a Lucide
 * component, or a Lucide id ("chart-column") loaded on demand; an id Lucide does not have draws
 * the seeded drawing.
 */
function EntityIcon({
  kind = "app",
  seed,
  icon,
  tone,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  kind?: EntityIconKind
  seed?: string
  /** A chosen drawing in place of the default one: a Lucide icon, or a Lucide id ("chart-column"). */
  icon?: Glyph | string
  /** A chosen tint of the tile, one of the seeded hues. */
  tone?: EntityIconTone
}) {
  const pick = kind === "app" && seed !== undefined ? hash(seed) : undefined
  const Default =
    kind === "app" ? APP_GLYPHS[pick === undefined ? 0 : pick % APP_GLYPHS.length]! : KIND_GLYPH[kind]
  const hue =
    tone !== undefined
      ? ENTITY_ICON_TONES[tone]
      : pick === undefined
        ? undefined
        : APP_HUES[(pick >>> 8) % APP_HUES.length]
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
      {children ??
        (typeof icon === "string" ? (
          // Until the drawing arrives the tile stands empty, at its size: no default flashes first.
          <React.Suspense fallback={null}>
            <LucideByName name={icon} fallback={Default} {...GLYPH_PROPS} />
          </React.Suspense>
        ) : (
          React.createElement(icon ?? Default, GLYPH_PROPS)
        ))}
    </span>
  )
}

export { EntityIcon, type EntityIconKind, type EntityIconTone }
