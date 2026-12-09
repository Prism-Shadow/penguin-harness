"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useControllableState } from "../lib/controlled"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

const TocContext = React.createContext<string | null>(null)

type ScrollRoot = HTMLElement | Window

/**
 * The heading that is "current" for a scroll position: the last one whose top has passed `offset`
 * pixels below the top of the scroll root, or the last heading once the root is scrolled to its
 * end (a short last section never reaches the top).
 */
function activeHeading(ids: string[], root: ScrollRoot, offset: number) {
  const top = root instanceof Window ? 0 : root.getBoundingClientRect().top
  const atEnd =
    root instanceof Window
      ? window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      : root.scrollTop + root.clientHeight >= root.scrollHeight - 2
  let current: string | null = null
  for (const id of ids) {
    const el = document.getElementById(id)
    if (!el) continue
    if (el.getBoundingClientRect().top - top <= offset) current = id
  }
  if (atEnd && ids.length) {
    const last = ids[ids.length - 1]
    if (document.getElementById(last)) current = last
  }
  return current ?? ids[0] ?? null
}

/**
 * A page's table of contents that follows the reader: the link of the section in view is marked
 * current. It reads its targets from its own `TocLink`s (`href="#id"`) and watches the window, or
 * the element `container` returns. Pass `value` to drive the current section yourself.
 */
function Toc({
  value: valueProp,
  defaultValue = null,
  onValueChange,
  offset = 96,
  container,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"nav">, "defaultValue"> & {
  /** The id of the current section. */
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (id: string | null) => void
  /** How far below the top of the scroll root a heading counts as reached, in pixels. */
  offset?: number
  /** The scrolling element, when it is not the window. */
  container?: () => HTMLElement | null | undefined
}) {
  const t = useKitStrings()
  const [active, setActive] = useControllableState(valueProp, defaultValue)
  const navRef = React.useRef<HTMLElement>(null)
  const latest = React.useRef({ onValueChange, active })
  latest.current = { onValueChange, active }

  React.useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    // The first current link is marked at once; from then on the change of link fades.
    // Two frames: the first marked link has to be painted before transitions are turned on.
    const settle = () =>
      requestAnimationFrame(() => requestAnimationFrame(() => (nav.dataset.settled = "")))
    if (valueProp !== undefined) {
      settle()
      return
    }
    const root: ScrollRoot = container?.() ?? window
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const ids = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
          .map((a) => decodeURIComponent(a.hash.slice(1)))
          .filter(Boolean)
        const next = activeHeading(ids, root, offset)
        if (next !== latest.current.active) {
          setActive(next)
          latest.current.onValueChange?.(next)
        }
        if (!("settled" in nav.dataset)) settle()
      })
    }
    update()
    root.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [valueProp, container, offset, setActive])

  return (
    <TocContext.Provider value={active}>
      <nav
        ref={navRef}
        data-slot="toc"
        aria-label={props["aria-labelledby"] ? undefined : t.onThisPage}
        className={cn("pk-toc flex flex-col", className)}
        {...props}
      >
        {children}
      </nav>
    </TocContext.Provider>
  )
}

/** The heading above the list. Without children it reads "On this page". */
function TocTitle({ className, children, ...props }: React.ComponentProps<"div">) {
  const t = useKitStrings()
  return (
    <div data-slot="toc-title" className={cn("pk-toc-title", className)} {...props}>
      {children ?? t.onThisPage}
    </div>
  )
}

function TocList({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="toc-list" className={cn("pk-toc-list flex flex-col", className)} {...props} />
}

/** One entry. `level` indents it: 2 for a section, 3 for a subsection, 4 below that. */
function TocItem({
  level = 2,
  className,
  style,
  ...props
}: React.ComponentProps<"li"> & { level?: 2 | 3 | 4 }) {
  return (
    <li
      data-slot="toc-item"
      data-level={level}
      className={cn("pk-toc-item min-w-0", className)}
      style={{ "--toc-depth": level - 2, ...style } as React.CSSProperties}
      {...props}
    />
  )
}

/**
 * A link to a section: `href="#id"`. The current section's link is marked with `aria-current`.
 * `render` swaps the anchor for a router's link (`render={<RouterLink to="#install" />}`).
 */
function TocLink({ className, href, ref, render, ...props }: useRender.ComponentProps<"a">) {
  const active = React.useContext(TocContext)
  const titleRef = useOverflowTitle<HTMLAnchorElement>({ title: props.title })
  const composedRef = useComposedRefs(ref, titleRef)
  const id = href?.startsWith("#") ? decodeURIComponent(href.slice(1)) : undefined
  const current = id != null && id === active
  return useRender({
    defaultTagName: "a",
    render,
    ref: composedRef,
    props: mergeProps<"a">(
      {
        href,
        "aria-current": current ? "location" : undefined,
        className: cn("pk-toc-link relative block truncate", className),
      },
      props
    ),
    state: { slot: "toc-link", active: current },
    stateAttributesMapping: { active: (value: boolean) => (value ? { "data-active": "" } : null) },
  })
}

export { Toc, TocTitle, TocList, TocItem, TocLink }
