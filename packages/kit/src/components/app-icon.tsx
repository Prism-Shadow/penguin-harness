import * as React from "react"
import { cn } from "../lib/utils"

// An app's icon: the full-colour crafted drawing every app and plugin we ship wears (upstream
// main's registry, `scripts/gen-app-icons.mjs`), on its tile. The drawings are static SVG files
// loaded with an <img> when an icon is first drawn, never code in the kit's bundle; their colours
// are the app's own, the same in every theme and mode, like a phone's icons. The theme gives the
// corner and the shadow only.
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
// Under 28px, and as a `disc`, the small drawing is used: the finishing details drop out and the
// object casts no shadow.

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

// The tiles a mark may wear: saturated enough to carry white.
type AppIconHue = "blue" | "sky" | "green" | "teal" | "orange" | "red" | "purple" | "graphite"

type Glob = (pattern: string, options: { eager: true; query: string; import: string }) => Record<string, string>
let files: Record<string, string> | undefined

/** The URL of an artwork file, or undefined when there is none (or no bundler emitted them). */
function asset(name: string): string | undefined {
  if (!files)
    try {
      files = (import.meta as ImportMeta & { glob: Glob }).glob("../assets/app-icons/*.svg", {
        eager: true,
        query: "?url&no-inline",
        import: "default",
      })
    } catch {
      files = {}
    }
  return files[`../assets/app-icons/${name}.svg`]
}

function AppIcon({
  app,
  plugin,
  image,
  mark,
  hue = "blue",
  size = 48,
  shape = "tile",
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
  const small = shape === "disc" || size < 28
  // Another scope's plugin, or an app we do not ship, names no file, so it has no drawing.
  const art = [app && `app-${app.replaceAll("/", "--")}`, plugin && `plugin-${plugin.replace("@penguinharness/", "")}`].find(
    (stem) => stem && asset(stem)
  )
  const picture = !art && image !== undefined && image !== failed ? image : undefined
  const marked = !art && !picture && mark !== undefined
  const tile = marked ? hue : undefined
  const src = picture ?? asset(marked ? `tile-${tile}` : `${art ?? "default"}${small ? ".sm" : ""}`)
  return (
    <span
      data-slot="app-icon"
      data-shape={shape}
      data-hue={tile}
      aria-hidden="true"
      className={cn("pk-app-icon relative flex shrink-0 items-center justify-center overflow-hidden bg-muted", className)}
      style={{ width: size, height: size, ...style }}
      {...props}
    >
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          className="absolute size-full"
          draggable={false}
          decoding="async"
          onError={picture ? () => setFailed(picture) : undefined}
        />
      )}
      {marked && React.createElement(mark!, { className: "relative", style: { width: "58%", height: "58%" } })}
    </span>
  )
}

export { AppIcon, type AppIconHue }
