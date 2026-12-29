import * as React from "react"
import { sizeWatch } from "./observe-size"

/** Default reveal distance (24 spacing units = 96px at 4px spacing). */
const FADE_REVEAL_PX = 96

function easeFade(dist: number, maxScroll: number): string {
  if (maxScroll <= 1) return "0"
  const reveal = Math.min(FADE_REVEAL_PX, maxScroll)
  const p = Math.min(1, Math.max(0, dist / reveal))
  const eased = p * p * (3 - 2 * p)
  return eased <= 0.005 ? "0" : eased >= 0.995 ? "1" : eased.toFixed(2)
}

type FadeAxis = "x" | "y" | "both"
/** How much of the fade each edge shows, by its custom property. */
type Fades = Record<string, string>
const fadeStates = new WeakMap<HTMLElement, Fades>()
const trackedFadeAxes = new WeakMap<HTMLElement, FadeAxis>()
let scrollFadeListenerAttached = false

function readFadeSnapshot(el: HTMLElement, axis: FadeAxis) {
  const fades: Fades = {}
  if (axis !== "x") {
    const room = el.scrollHeight - el.clientHeight
    fades["--_sf-t"] = easeFade(el.scrollTop, room)
    fades["--_sf-b"] = easeFade(room - el.scrollTop, room)
  }
  if (axis !== "y") {
    const room = el.scrollWidth - el.clientWidth
    const start = Math.abs(el.scrollLeft)
    fades["--_sf-s"] = easeFade(start, room)
    fades["--_sf-e"] = easeFade(room - start, room)
  }
  return { el, fades }
}

function writeFadeSnapshot({ el, fades }: ReturnType<typeof readFadeSnapshot>) {
  const written = fadeStates.get(el) ?? {}
  for (const [edge, value] of Object.entries(fades))
    if ((written[edge] ?? "0") !== value) el.style.setProperty(edge, value)
  fadeStates.set(el, { ...written, ...fades })
}

export function syncScrollFade(el: HTMLElement, axis: FadeAxis = "both") {
  ensureScrollFadeListener()
  trackedFadeAxes.set(el, axis)
  writeFadeSnapshot(readFadeSnapshot(el, axis))
}

function ensureScrollFadeListener() {
  if (scrollFadeListenerAttached || typeof document === "undefined") return
  scrollFadeListenerAttached = true
  document.addEventListener(
    "scroll",
    (event) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      let axis = trackedFadeAxes.get(target)
      if (!axis) {
        const cls = target.className
        if (typeof cls !== "string" || !cls.includes("scroll-fade")) return
        axis = "both"
      }
      syncScrollFade(target, axis)
    },
    { capture: true, passive: true }
  )
}

/** Which axes of an element overflow: `"x"`, `"y"`, `"x y"`, or `"none"`. */
function overflowAxes(el: HTMLElement) {
  const x = el.scrollWidth > el.clientWidth + 1
  const y = el.scrollHeight > el.clientHeight + 1
  return x && y ? "x y" : x ? "x" : y ? "y" : "none"
}

type OverflowJob = {
  el: HTMLElement
  update?: (axes: string) => void
  last: string | null
  fadeAxis: FadeAxis
  /** Its content's width at the last look, and when it was first too wide. */
  across: number
  wrapped: number
}

/**
 * A table that scrolls keeps its long cells on one line (`data-cell-line`), and is wider for it.
 * Whether it fits again is asked without the mark: once its box has the room the wrapped cells
 * took, or its content got narrower.
 */
function lookAt(job: OverflowJob) {
  const { el, last } = job
  let axes = overflowAxes(el)
  let across = el.scrollWidth
  const over = axes.includes("x")
  if (over && !last?.includes("x")) job.wrapped = across
  else if (
    over &&
    (el.clientWidth + 1 >= job.wrapped || across < job.across) &&
    el.querySelector("[data-cell-line]")
  ) {
    el.setAttribute("data-overflow", "none")
    axes = overflowAxes(el)
    job.wrapped = el.scrollWidth
    if (axes.includes("x")) el.setAttribute("data-overflow", axes)
    else across = 0
  }
  job.across = across
  return axes
}
const overflowJobs = new Map<Element, OverflowJob>()

/** The boxes of a pass together: every one is read before one is written. */
function runOverflowJobs(jobs: Iterable<OverflowJob>) {
  const found = [...jobs].filter(({ el }) => el.isConnected).map((job) => {
    const axes = job.update ? lookAt(job) : job.last
    return { job, axes, fade: readFadeSnapshot(job.el, job.fadeAxis) }
  })
  for (const { job, axes } of found) {
    if (axes === job.last) continue
    job.last = axes
    job.update!(axes!)
  }
  for (const { fade } of found) writeFadeSnapshot(fade)
}

/** The boxes and what stands in them. */
const overflowSizes = sizeWatch((els) => {
  runOverflowJobs(new Set(els.flatMap((el) => [el, el.parentElement].flatMap((box) => overflowJobs.get(box!) ?? []))))
})

const changedJobs = new Set<OverflowJob>()
let overflowFrame = 0

/**
 * Calls `update` with the overflowing axes whenever the element or one of its children changes size, or
 * children come and go. The first answer comes between a frame's layout and its paint: start in a
 * layout effect.
 */
function observeOverflow(
  el: HTMLElement,
  update?: (axes: string) => void,
  deep = false,
  fadeAxis: FadeAxis = "both"
) {
  ensureScrollFadeListener()
  trackedFadeAxes.set(el, fadeAxis)
  const job: OverflowJob = { el, update, last: null, fadeAxis, across: 0, wrapped: 0 }
  overflowJobs.set(el, job)
  const watched = new Map<Element, () => void>([[el, overflowSizes.watch(el)]])
  const watchChildren = () => {
    for (const child of el.children)
      if (!watched.has(child)) watched.set(child, overflowSizes.watch(child as HTMLElement))
  }
  watchChildren()
  const mutation = new MutationObserver(() => {
    watchChildren()
    changedJobs.add(job)
    overflowFrame ||= requestAnimationFrame(() => {
      overflowFrame = 0
      runOverflowJobs(changedJobs)
      changedJobs.clear()
    })
  })
  mutation.observe(el, { childList: true, subtree: deep, characterData: deep })
  return () => {
    changedJobs.delete(job)
    overflowJobs.delete(el)
    trackedFadeAxes.delete(el)
    for (const stop of watched.values()) stop()
    mutation.disconnect()
  }
}

/**
 * Keeps the fade of a scroller with a `scroll-fade-*` class true to what lies past its edges: at
 * rest, as it scrolls, and as its content grows. Without this (or a component that has it) the
 * class alone draws no fade. Returns the way to stop.
 */
export function watchScrollFade(el: HTMLElement, axis: FadeAxis = "both"): () => void {
  return observeOverflow(el, undefined, false, axis)
}

export function useScrollFade<T extends HTMLElement>(axis: FadeAxis = "both") {
  const ref = React.useRef<T>(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    return watchScrollFade(el, axis)
  }, [axis])
  return ref
}

type NearCb = () => void
let nearObserver: IntersectionObserver | null = null
const nearCbs = new WeakMap<Element, NearCb>()

function getNearObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null
  nearObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const cb = nearCbs.get(entry.target)
        if (!cb) continue
        nearCbs.delete(entry.target)
        nearObserver?.unobserve(entry.target)
        cb()
      }
    },
    // rootMargin counts from the window alone: in a box that scrolls, what is outside the box would
    // only be near once it is on screen. scrollMargin is the same for such boxes.
    { rootMargin: "400px 0px", scrollMargin: "400px 0px" } as IntersectionObserverInit
  )
  return nearObserver
}

function scrollerOf(el: Element): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box
  }
  return null
}

// Runs `change`, which gives `el` another height at once, and keeps what is under `el` where it is
// on screen when `el` reaches over the upper edge of the box it scrolls in. The browser does that
// by itself for what is wholly above the edge; across it, it holds on to the part that changes.
export function holdBelow(el: Element | null, change: () => void) {
  const scroller = el && scrollerOf(el)
  // A box that says "none" places its content itself, such as a chat that follows its end.
  if (!scroller || getComputedStyle(scroller).overflowAnchor === "none") return change()
  const edge = scroller.getBoundingClientRect().top
  const before = el.getBoundingClientRect()
  change()
  if (before.top >= edge || before.bottom <= edge) return
  const moved = el.getBoundingClientRect().bottom - before.bottom
  if (moved !== 0) scroller.scrollTop += moved
}

export function useNearViewport<T extends Element>(initial = false): [React.RefObject<T | null>, boolean] {
  const ref = React.useRef<T | null>(null)
  const [near, setNear] = React.useState(
    () => initial || typeof IntersectionObserver === "undefined"
  )
  React.useEffect(() => {
    if (near) return
    const el = ref.current
    const io = getNearObserver()
    if (!el || !io) {
      setNear(true)
      return
    }
    nearCbs.set(el, () => setNear(true))
    io.observe(el)
    return () => {
      nearCbs.delete(el)
      io.unobserve(el)
    }
  }, [near])
  return [ref, near]
}

export function useScrollFocusable<T extends HTMLElement>(tabIndex?: number, getLabel?: (el: T) => string) {
  const ref = React.useRef<T>(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const manage = tabIndex === undefined
    const stop = observeOverflow(
      el,
      (axes) => {
        el.setAttribute("data-overflow", axes)
        if (!manage) return
        const over = axes !== "none"
        if (over) el.tabIndex = 0
        else el.removeAttribute("tabindex")
        if (getLabel) {
          if (over) {
            el.setAttribute("role", "group")
            el.setAttribute("aria-label", getLabel(el))
          } else {
            el.removeAttribute("role")
            el.removeAttribute("aria-label")
          }
        }
      },
      manage && !!getLabel
    )
    return () => {
      stop()
      el.removeAttribute("data-overflow")
      if (manage && getLabel) {
        el.removeAttribute("role")
        el.removeAttribute("aria-label")
      }
    }
  }, [tabIndex, getLabel])
  return ref
}
