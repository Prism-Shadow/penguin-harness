import * as React from "react"
import { APP_ICON_LIGHTS, TILE_LIGHTS } from "../lib/app-icon-lights"
import { cn, cssUrl } from "../lib/utils"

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
// 2. `image`: a third party's full-colour picture filling a tile.
// 3. `mark`, a monochrome glyph (a Lucide icon, or the URL of a third party's monochrome SVG): drawn
//    in white (`currentColor`) on the saturated tile `hue` (blue when absent).
// 4. The default app icon, a puzzle piece. Never a letter.
//
// A third party's picture comes over the network: until it is there, and when it doesn't come, what
// follows it in this list stands in its place, at the same size. A failed request is made once more
// after a moment, and again whenever the connection is back.
//
// A tile's corner is 22% in every theme, and from 28px up it has the theme's shadow. `size` is in
// px at the default text size, and grows with the text around it.

type Glyph = React.ComponentType<React.ComponentProps<"svg">>

// The tiles a mark may wear: saturated enough to carry white.
type AppIconHue = "blue" | "sky" | "green" | "teal" | "orange" | "red" | "purple" | "graphite"

const RETRY_MS = 2000

// The pictures that have been drawn since the page opened: the browser still holds them, so the next
// icon that wants one draws it at once.
const HAD = new Set<string>()

/** Asks for the picture at `src`: whether it is here, and the props of the `<img>` that asks. */
function useRequest(src: string | undefined) {
  // What is known of which picture; nothing yet of any other.
  const [answer, setAnswer] = React.useState<{ src: string; is: "here" | "failed" | "asked again" }>()
  const tried = React.useRef<string>(undefined)
  const is = answer?.src === src ? answer?.is : src !== undefined && (HAD.has(src) || src.startsWith("data:")) ? "here" : undefined
  React.useEffect(() => {
    if (is !== "failed") return
    const again = () => {
      tried.current = src
      setAnswer({ src: src!, is: "asked again" })
    }
    const timer = tried.current === src ? undefined : setTimeout(again, RETRY_MS)
    window.addEventListener("online", again)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("online", again)
    }
  }, [is, src])
  const here = () => {
    HAD.add(src!)
    setAnswer((known) => (known?.src === src && known?.is === "here" ? known : { src: src!, is: "here" }))
  }
  return {
    is,
    img: {
      alt: "",
      src,
      // One the browser holds already is drawn in the frame the icon comes with.
      ref: (img: HTMLImageElement | null) => void (is !== "here" && img?.complete && img.naturalWidth > 0 && here()),
      onLoad: here,
      onError: () => {
        HAD.delete(src!)
        setAnswer({ src: src!, is: "failed" })
      },
    },
  }
}

/** A monochrome SVG as a glyph in the text's colour: a mask, so nothing of it enters the page as markup. */
function Mask({ src }: { src: string }) {
  const mask = `${cssUrl(src)} center / contain no-repeat`
  return <span style={{ background: "currentColor", mask, WebkitMask: mask }} />
}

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

// A plugin that is one app wears that app's drawing. Everything else has a drawing of its own.
const SAME: Record<string, string> = {
  "task-manager": "tasks",
  storage: "storage",
  "use-bento-slides": "use-bento-slides--slides",
  "penguin-support": "penguin-support--support",
  "rsi-workbench": "rsi-workbench--benchmark",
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
  mark?: Glyph | string
  hue?: AppIconHue
  size?: number
}) {
  // Another scope's plugin, or an app we do not ship, names no file, so it has no drawing. A plugin
  // is looked up only among plugins (a bare name is ours, as main's `pluginArtOf`), so none can take
  // an app's drawing by naming itself after an app id.
  const name = plugin?.replace(/^@penguinharness\//, "")
  const file = app !== undefined ? app.replace("/", "--") : name && (SAME[name] ?? `@penguinharness--${name}`)
  const art = file ? ART[file] : undefined
  const theirs = art === undefined ? image : undefined
  const picture = useRequest(art ?? theirs)
  const url = art === undefined && typeof mark === "string" ? mark : undefined
  // The mark's SVG is asked for when nothing goes before it.
  const drawnMark = useRequest(theirs === undefined || picture.is === "failed" ? url : undefined)
  // Our own drawing stands in its place from the start: before it is here nothing else is drawn there.
  const own = art !== undefined && picture.is !== "failed" && picture.is !== "asked again"
  const pictured = theirs !== undefined && picture.is === "here"
  const marked =
    art === undefined && !pictured && (typeof mark === "string" ? drawnMark.is === "here" && <Mask src={mark} /> : mark && React.createElement(mark))
  // A picture sits on the white tile, a mark on its hue's; a drawing on none.
  const tile = pictured ? "white" : marked && hue
  // The colour a destination card lights up in behind it. Nobody knows that of another's picture.
  const light = own ? APP_ICON_LIGHTS[file!] : marked ? TILE_LIGHTS[hue] : !pictured && APP_ICON_LIGHTS.default
  return (
    <span
      data-form={!tile ? "drawing" : size < 28 ? "small" : "tile"}
      aria-hidden="true"
      className={cn("pk-app-icon", className)}
      style={{
        width: `${size / 16}rem`,
        height: `${size / 16}rem`,
        ...(tile && { background: `var(--app-tile-${tile})` }),
        ...(light && { "--icon-light": light }),
        ...style,
      } as React.CSSProperties}
      {...props}
    >
      {picture.img.src !== undefined && picture.is !== "failed" && <img key="picture" {...picture.img} hidden={!own && !pictured} />}
      {drawnMark.img.src !== undefined && drawnMark.is !== "failed" && <img key="mark" {...drawnMark.img} hidden />}
      {marked}
      {!own && !pictured && !marked && <img src={ART.default} alt="" />}
    </span>
  )
}

/** An icon with a small mark on its bottom corner: the Agent that tells two apps of one name apart. */
function AppIconOwned({ owner, children, ...props }: React.ComponentProps<"span"> & { owner: React.ReactNode }) {
  return (
    <span data-slot="app-icon-owned" className="pk-app-icon-owned" {...props}>
      {children}
      <span className="pk-app-icon-owner">{owner}</span>
    </span>
  )
}

// The drawings by file name: a page may warm the ones it will draw soon.
export { AppIcon, AppIconOwned, ART as APP_ICON_FILES, type AppIconHue }
