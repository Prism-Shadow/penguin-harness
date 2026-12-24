import * as React from "react"
import { cn } from "../lib/utils"

// An app's icon. Every app and plugin we ship wears the owner's own drawing (2026-12-24): flat, in
// full colour, standing free on whatever is under it, with no tile, corner or shadow. The drawings
// are static SVG files (`src/assets/app-icons/<name>.svg`) loaded with an <img>, never code in the
// kit's bundle, and one file serves every size. Their colours are the same in every theme and mode:
// an app icon is an identity, like an avatar.
//
// What it draws, first that applies:
// 1. `app` (an app id: a system page key such as `models`, a session tool's kind such as
//    `terminal`, an installed workbench's `<plugin>/<workbench>`) or `plugin` (our plugin's
//    package name, scoped or short): its drawing, when it has one.
// 2. `image`: a third party's full-colour picture filling a tile; one that fails to load gives
//    way to what follows.
// 3. `mark`, a monochrome glyph (a Lucide icon, a third party's monochrome SVG): drawn in white
//    (`currentColor`) on the saturated tile `hue` (blue when absent).
// 4. The default app icon, a puzzle piece. Never a letter.
//
// A tile's corner is 22% in every theme, and from 28px up it has the theme's shadow. `size` is in
// px at the default text size, and grows with the text around it.

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

// The tiles a mark may wear: saturated enough to carry white.
type AppIconHue = "blue" | "sky" | "green" | "teal" | "orange" | "red" | "purple" | "graphite"

type Glob = (pattern: string, options: { eager: true; query: string; import: string }) => Record<string, string>

// Every drawing's URL by its file's name (`models`, `@penguinharness--goal`, `idea--rag`). A host
// may swap one for an inlined URL (the Web App inlines its own apps' drawings).
const ART: Record<string, string> = {}
const files = (import.meta as ImportMeta & { glob: Glob }).glob("../assets/app-icons/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
}) as Record<string, string>
for (const path in files) ART[path.slice(20, -4)] = files[path]

// A plugin that is one app wears that app's drawing.
const SAME: Record<string, string> = {
  "browser-automation": "builtin-browser",
  "task-manager": "tasks",
  storage: "storage",
  "use-bento-slides": "use-bento-slides--slides",
  "penguin-support": "penguin-support--support",
  "rsi-workbench": "rsi-workbench--benchmark",
  "agent-state-gitcl": "@penguinharness--agent-state-gix",
}

function AppIcon({
  app,
  plugin,
  image,
  mark,
  hue = "blue",
  size = 48,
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
}) {
  const [failed, setFailed] = React.useState<string>()
  // Another scope's plugin, or an app we do not ship, names no file, so it has no drawing. A plugin
  // is looked up only among plugins (a bare name is ours, as main's `pluginArtOf`), so none can take
  // an app's drawing by naming itself after an app id.
  const name = plugin?.replace(/^@penguinharness\//, "")
  const own = app !== undefined ? ART[app.replace("/", "--")] : name && ART[SAME[name] ?? `@penguinharness--${name}`]
  const picture = !own && image !== failed && image
  const marked = !own && !picture && mark
  // A picture sits on the white tile, a mark on its hue's; a drawing on none.
  const tile = picture ? "white" : marked && hue
  return (
    <span
      data-form={!tile ? "drawing" : size < 28 ? "small" : "tile"}
      aria-hidden="true"
      className={cn("pk-app-icon", className)}
      style={{
        width: `${size / 16}rem`,
        height: `${size / 16}rem`,
        ...(tile && { background: `var(--app-tile-${tile})` }),
        ...style,
      }}
      {...props}
    >
      {marked ? React.createElement(marked) : <img src={picture || own || ART.default} alt="" onError={() => setFailed(image)} />}
    </span>
  )
}

// The drawings by file name: a page may warm the ones it will draw soon.
export { AppIcon, ART as APP_ICON_FILES, type AppIconHue }
