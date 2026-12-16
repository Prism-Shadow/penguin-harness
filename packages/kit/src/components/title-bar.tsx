"use client"

import * as React from "react"
import { cva } from "class-variance-authority"
import { incrementFlag } from "../lib/dom-flag"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

/**
 * The desktop window's title bar, drawn by the page where the system's would be (Electron's
 * `titleBarStyle: "hidden"` / Window Controls Overlay, or a frameless window).
 *
 * The bar drags the window (`app-region: drag`); every interactive element on it (buttons, links,
 * inputs, tabs, anything marked `data-no-drag`) does not, so it can still be clicked. Its height is
 * `--title-bar-height`, by default the Window Controls Overlay's band (`env(titlebar-area-height)`)
 * and 2.5rem where there is none (a browser, a frameless window).
 *
 * `platform` says whose window it is:
 * - `mac` keeps the start clear for the traffic lights the system draws (`env(titlebar-area-x)`,
 *   else 5rem).
 * - `windows` and `linux` keep the end clear for the caption buttons when the system draws them
 *   (Window Controls Overlay); with a frameless window, put `TitleBarControls` at the end instead.
 * - Omitted, the bar reserves nothing (a browser).
 *
 * `reserveControls` keeps the end clear for caption buttons the page draws outside the bar.
 */
type TitleBarPlatform = "mac" | "windows" | "linux"

const TitleBarContext = React.createContext<TitleBarPlatform | undefined>(undefined)

function TitleBar({
  className,
  platform,
  reserveControls = false,
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  /** Whose window it is: decides which end the system's own controls take. */
  platform?: TitleBarPlatform
  /**
   * Keep the end clear for `TitleBarControls` drawn outside the bar (pinned to the window's corner
   * so every page has them): as wide as the platform's three buttons, `--title-bar-controls-width`.
   */
  reserveControls?: boolean
}) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (parent?.getAttribute("data-slot") !== "app-shell") return
    return incrementFlag(parent, "data-has-title-bar")
  }, [])
  return (
    <TitleBarContext.Provider value={platform}>
      {/* Window chrome, not the page's banner: a div, so it does not add a second banner landmark
          beside the app's own header. */}
      <div
        ref={composedRef}
        data-slot="title-bar"
        data-platform={platform}
        data-reserve-controls={reserveControls ? "" : undefined}
        className={cn(
          "pk-title-bar relative flex h-(--title-bar-height) shrink-0 items-center select-none",
          className
        )}
        {...props}
      />
    </TitleBarContext.Provider>
  )
}

/**
 * The width kept clear at the bar's busier end, written to `--title-bar-title-reserve` on a
 * centred title: the bar's own padding there (the traffic lights' gutter, the caption buttons'
 * reserve) and whatever else is on the bar at that end, plus a gap. The title is then centred on the
 * bar and at most as wide as the space between the two reserves.
 *
 * When the title's text is wider than that centred room (a phone-width window), the part sets
 * `data-centred="false"` and the title goes back into the flow after the leading controls, start
 * aligned, so it uses the bar up to its end padding and truncates only there. Both numbers (the
 * text's natural width and the bar minus two reserves) are independent of which mode is showing,
 * so the switch cannot oscillate.
 */
function useCentredTitleReserve(enabled: boolean) {
  const self = React.useRef<HTMLDivElement | null>(null)
  React.useLayoutEffect(() => {
    const title = self.current
    const bar = title?.parentElement
    if (!enabled || !title || !bar) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = bar.getBoundingClientRect()
        const style = getComputedStyle(bar)
        const gap = parseFloat(style.columnGap) || 0
        let reserve = Math.max(parseFloat(style.paddingLeft) || 0, parseFloat(style.paddingRight) || 0)
        for (const child of Array.from(bar.children)) {
          if (child === title || !(child instanceof HTMLElement)) continue
          const rect = child.getBoundingClientRect()
          if (rect.width === 0) continue
          const left = rect.right - box.left
          const right = box.right - rect.left
          reserve = Math.max(reserve, (rect.left + rect.right) / 2 < (box.left + box.right) / 2 ? left : right)
        }
        const clear = Math.ceil(reserve + gap)
        title.style.setProperty("--title-bar-title-reserve", `${clear}px`)
        // The text's own width, whatever box it is in now (a range measures the laid-out text,
        // not the truncated box).
        const range = document.createRange()
        range.selectNodeContents(title)
        // Engines without layout (jsdom) have no Range geometry: measure the box instead.
        const natural = Math.ceil(
          typeof range.getBoundingClientRect === "function"
            ? range.getBoundingClientRect().width
            : title.scrollWidth,
        )
        const room = box.width - 2 * clear
        title.dataset.centred = natural <= room ? "true" : "false"
      })
    }
    measure()
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(measure)
    mutation?.observe(title, { childList: true, characterData: true, subtree: true })
    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelAnimationFrame(frame)
        mutation?.disconnect()
      }
    }
    const resize = new ResizeObserver(measure)
    resize.observe(bar)
    for (const child of Array.from(bar.children)) if (child !== title) resize.observe(child)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutation?.disconnect()
      delete title.dataset.centred
    }
  }, [enabled])
  return self
}

/**
 * The window's or the page's name: takes the free space and ends in an ellipsis. `align="center"`
 * centres it on the bar itself, as macOS centres a window's title, not in the space the traffic
 * lights and the controls beside them leave; it stays clear of both ends and truncates evenly.
 */
function TitleBarTitle({
  className,
  ref,
  align = "start",
  ...props
}: React.ComponentProps<"div"> & {
  /** `center` centres the title on the whole bar (macOS), whatever sits at either end. */
  align?: "start" | "center"
}) {
  // Cut short, it carries its full text as a tooltip.
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const reserveRef = useCentredTitleReserve(align === "center")
  const composedRef = useComposedRefs(titleRef, reserveRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="title-bar-title"
      data-align={align}
      className={cn("pk-title-bar-title min-w-0 flex-1 truncate", className)}
      {...props}
    />
  )
}

/**
 * Minimize, maximize (or restore) and close, at the bar's end, for a window whose system draws
 * none. The group sits above dialogs' scrims, as the system's own buttons would, so a window with
 * a dialog open can still be minimized or closed.
 *
 * Inside a `TitleBar` it takes the bar's `platform`. Outside one (pinned to the window's corner,
 * beside a `TitleBar` with `reserveControls`), pass `platform` itself.
 */
function TitleBarControls({
  className,
  platform: platformProp,
  ...props
}: React.ComponentProps<"div"> & {
  /** Whose buttons to draw; defaults to the enclosing `TitleBar`'s platform, else Windows. */
  platform?: TitleBarPlatform
}) {
  const inherited = React.useContext(TitleBarContext)
  const platform = platformProp ?? inherited
  return (
    <div
      role="group"
      data-slot="title-bar-controls"
      data-platform={platform ?? "windows"}
      className={cn(
        "pk-title-bar-controls relative ms-auto flex shrink-0 items-center self-stretch",
        className
      )}
      {...props}
    />
  )
}

type TitleBarAction = "minimize" | "maximize" | "restore" | "close"

/** Caption glyphs drawn on a 10px grid with a 1px stroke, as Windows and GNOME draw theirs. */
const glyphs: Record<TitleBarAction, React.ReactNode> = {
  minimize: <path d="M0 5.5h10" />,
  maximize: <rect x="0.5" y="0.5" width="9" height="9" rx="1" />,
  restore: (
    <>
      <rect x="0.5" y="2.5" width="7" height="7" rx="1" />
      <path d="M2.5 2.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
    </>
  ),
  close: <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />,
}

const titleBarControlVariants = cva(
  "pk-title-bar-control inline-flex shrink-0 items-center justify-center outline-none",
  {
    variants: {
      action: {
        minimize: "pk-title-bar-control-action-minimize",
        maximize: "pk-title-bar-control-action-maximize",
        restore: "pk-title-bar-control-action-restore",
        close: "pk-title-bar-control-action-close",
      },
    },
  }
)

/**
 * One caption button. `action` picks its glyph and its name ("Minimize", "Close window", from the
 * kit strings); `aria-label` or children override them. Wire `onClick` to the window.
 */
function TitleBarControl({
  className,
  action,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  action: TitleBarAction
}) {
  const t = useKitStrings()
  const label = {
    minimize: t.minimizeWindow,
    maximize: t.maximizeWindow,
    restore: t.restoreWindow,
    close: t.closeWindow,
  }[action]
  return (
    <button
      type="button"
      data-slot="title-bar-control"
      data-action={action}
      aria-label={label}
      title={label}
      className={cn(titleBarControlVariants({ action }), className)}
      {...props}
    >
      {children ?? (
        <svg
          aria-hidden="true"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth={1}
          className="size-2.5 overflow-visible"
        >
          {glyphs[action]}
        </svg>
      )}
    </button>
  )
}

/** The platform of the enclosing `TitleBar`, for a part drawn inside one. */
function useTitleBarPlatform(): TitleBarPlatform | undefined {
  return React.useContext(TitleBarContext)
}

export {
  TitleBar,
  TitleBarTitle,
  TitleBarControls,
  TitleBarControl,
  titleBarControlVariants,
  useTitleBarPlatform,
  type TitleBarPlatform,
  type TitleBarAction,
}
