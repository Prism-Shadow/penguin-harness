import * as React from "react"
import { cn } from "../lib/utils"

// An app's icon: the full-colour crafted drawing every app and plugin we ship wears (upstream
// main's registry, written as files by `scripts/gen-app-icons.mjs`), on its tile. The drawings are
// static SVG files loaded with an <img>, never code in the kit's bundle; until one arrives its tile
// stands in its own colour (`--app-tile-<hue>`), so a late drawing fills its tile rather than
// appearing out of a grey hole. Colours are the app's own, the same in every theme and mode, and
// so is the corner (22%): an app icon is an identity, like an avatar. The theme gives the shadow.
//
// What it draws, first that applies:
// 1. `app` (an app id: a system page key such as `models`, a session tool's kind such as
//    `terminal`, an installed workbench's `<plugin>/<workbench>`) or `plugin` (our plugin's
//    package name, scoped or short): its drawing, when it has one.
// 2. `image`: a third party's full-colour picture filling the tile; one that fails to load gives
//    way to what follows.
// 3. `mark`, a monochrome glyph (a Lucide icon, a third party's monochrome SVG): drawn in white
//    (`currentColor`) on the saturated tile `hue` (blue when absent).
// 4. The default app icon: an app's window on the white tile. Never a letter.
//
// Its forms are main's: from 28px up the tile with the object's soft shadow; under 28px the same
// drawing flat (no shadow, a tighter edge); `shape="disc"` the round mark a row wears, the
// drawing's simpler `mark` (or its layers without the fine ones) in a circle. `size` is in px at the
// default text size, and grows with the text around it.

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

// The tiles a mark may wear: saturated enough to carry white.
type AppIconHue = "blue" | "sky" | "green" | "teal" | "orange" | "red" | "purple" | "graphite"

type Glob = (pattern: string, options: { eager: true; query: string; import: string }) => Record<string, string>

// Every drawing by its stem and form (`models`, `modelsflat`, `@penguinharness--goal`): its URL
// and its tile, which the file's name carries (`<stem>.<tile>[.<form>].svg`). A host may swap a
// URL for an inlined one (the Web App inlines its own apps' drawings).
const ART: Record<string, [url: string, tile: string]> = {}
const files = (import.meta as ImportMeta & { glob: Glob }).glob("../assets/app-icons/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
}) as Record<string, string>
for (const path in files) {
  const [stem, tile, form = ""] = path.slice(20, -4).split(".")
  ART[stem + form] = [files[path], tile]
}

function AppIcon({
  app,
  plugin,
  image,
  mark,
  hue = "blue",
  size = 48,
  shape,
  className,
  style,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  app?: string
  plugin?: string
  image?: string
  mark?: Glyph
  hue?: AppIconHue
  size?: number
  shape?: "tile" | "disc"
}) {
  const [failed, setFailed] = React.useState<string>()
  const form = shape === "disc" ? "disc" : size < 28 ? "flat" : ""
  // Another scope's plugin, or an app we do not ship, names no file, so it has no drawing.
  // A plugin is looked up only under our scope (a bare name is ours, as main's `pluginArtOf`), so
  // no plugin can take an app's drawing by naming itself after an app id.
  const art = ART[(app ?? plugin?.replace(/^(@penguinharness\/)?/, "@penguinharness/"))?.replace("/", "--") + form]
  const picture = !art && image !== failed && image
  const marked = !art && !picture && mark
  // A picture sits on the white tile, a mark on its hue's.
  const [src, tile] = picture ? [picture, "white"] : marked ? [, hue] : art || ART["default" + form]
  return (
    <span
      data-form={form}
      aria-hidden="true"
      className={cn("pk-app-icon", className)}
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, background: `var(--app-tile-${tile})`, ...style }}
      {...props}
    >
      {marked ? React.createElement(marked) : <img src={src} alt="" onError={() => setFailed(image)} />}
    </span>
  )
}

// The drawings by key (`models`, `modelsflat`, `@penguinharness--goal`): a page may warm the
// files it will draw soon, the App Center its apps' tiles.
export { AppIcon, ART as APP_ICON_FILES, type AppIconHue }
