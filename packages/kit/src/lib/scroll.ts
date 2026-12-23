import * as React from "react"

/** Default reveal distance (24 spacing units = 96px at 4px spacing). */
const FADE_REVEAL_PX = 96

function easeFade(dist: number, maxScroll: number): string {
  if (maxScroll <= 1) return "0"
  const reveal = Math.min(FADE_REVEAL_PX, maxScroll)
  const p = dist <= 0 ? 0 : dist >= reveal ? 1 : dist / reveal
  if (p <= 0) return "0"
  if (p >= 1) return "1"
  const eased = p * p * (3 - 2 * p)
  return eased <= 0.005 ? "0" : eased >= 0.995 ? "1" : eased.toFixed(2)
}

type FadeAxis = "x" | "y" | "both"
type FadeState = { t?: string; b?: string; s?: string; e?: string }
const fadeStates = new WeakMap<HTMLElement, FadeState>()
const trackedFadeAxes = new WeakMap<HTMLElement, FadeAxis>()
let scrollFadeListenerAttached = false

type FadeSnapshot = {
  el: HTMLElement
  t?: string
  b?: string
  s?: string
  e?: string
}

function readFadeSnapshot(el: HTMLElement, axis: FadeAxis): FadeSnapshot {
  const snap: FadeSnapshot = { el }
  if (axis === "y" || axis === "both") {
    const maxY = el.scrollHeight - el.clientHeight
    if (maxY > 1) {
      const top = el.scrollTop
      snap.t = easeFade(top, maxY)
      snap.b = easeFade(maxY - top, maxY)
    } else {
      snap.t = "0"
      snap.b = "0"
    }
  }
  if (axis === "x" || axis === "both") {
    const maxX = el.scrollWidth - el.clientWidth
    if (maxX > 1) {
      const start = Math.abs(el.scrollLeft)
      snap.s = easeFade(start, maxX)
      snap.e = easeFade(maxX - start, maxX)
    } else {
      snap.s = "0"
      snap.e = "0"
    }
  }
  return snap
}

function writeFadeSnapshot(snap: FadeSnapshot) {
  let state = fadeStates.get(snap.el)
  if (!state) {
    state = { t: "0", b: "0", s: "0", e: "0" }
    fadeStates.set(snap.el, state)
  }
  const style = snap.el.style
  if (snap.t !== undefined && state.t !== snap.t) {
    state.t = snap.t
    style.setProperty("--_sf-t", snap.t)
  }
  if (snap.b !== undefined && state.b !== snap.b) {
    state.b = snap.b
    style.setProperty("--_sf-b", snap.b)
  }
  if (snap.s !== undefined && state.s !== snap.s) {
    state.s = snap.s
    style.setProperty("--_sf-s", snap.s)
  }
  if (snap.e !== undefined && state.e !== snap.e) {
    state.e = snap.e
    style.setProperty("--_sf-e", snap.e)
  }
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
const overflowJobs = new WeakMap<HTMLElement, OverflowJob>()
const pendingOverflow = new Set<OverflowJob>()
let overflowFrame = 0
let sharedOverflowRO: ResizeObserver | null = null

function runOverflowJobs(jobs: Iterable<OverflowJob>) {
  // Phase 1: batch all layout reads before any DOM attribute or style writes.
  const attrResults: Array<[OverflowJob, string]> = []
  const fadeResults: FadeSnapshot[] = []
  for (const job of jobs) {
    if (!job.el.isConnected) continue
    if (job.update) {
      const axes = lookAt(job)
      if (axes !== job.last) attrResults.push([job, axes])
    }
    fadeResults.push(readFadeSnapshot(job.el, job.fadeAxis))
  }
  // Phase 2: apply attribute and style writes together.
  for (const [job, axes] of attrResults) {
    job.last = axes
    job.update!(axes)
  }
  for (const snap of fadeResults) {
    writeFadeSnapshot(snap)
  }
}

function flushOverflow() {
  overflowFrame = 0
  if (pendingOverflow.size === 0) return
  const jobs = Array.from(pendingOverflow)
  pendingOverflow.clear()
  runOverflowJobs(jobs)
}

function scheduleOverflow(job: OverflowJob) {
  pendingOverflow.add(job)
  if (overflowFrame) return
  overflowFrame = requestAnimationFrame(flushOverflow)
}

function getSharedOverflowRO(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null
  if (!sharedOverflowRO) {
    sharedOverflowRO = new ResizeObserver((entries) => {
      // ResizeObserver fires immediately after layout, so reading scroll metrics here hits a
      // clean layout tree without forcing a synchronous reflow in a later frame.
      const batch = new Set<OverflowJob>()
      for (const entry of entries) {
        const target = entry.target as HTMLElement
        const own = overflowJobs.get(target)
        if (own) {
          pendingOverflow.delete(own)
          batch.add(own)
        }
        const parent = target.parentElement ? overflowJobs.get(target.parentElement) : undefined
        if (parent) {
          pendingOverflow.delete(parent)
          batch.add(parent)
        }
      }
      if (batch.size > 0) runOverflowJobs(batch)
    })
  }
  return sharedOverflowRO
}

/**
 * Watches whether an element's content overflows it and calls `update` with the overflowing axes
 * whenever the element or one of its children changes size, or children come and go. The first
 * answer comes between a frame's layout and its paint: start in a layout effect, or what depends on
 * it (a table's long cells go on one line once it scrolls) is drawn wrong for one frame.
 */
function observeOverflow(
  el: HTMLElement,
  update?: (axes: string) => void,
  deep = false,
  fadeAxis: FadeAxis = "both"
) {
  ensureScrollFadeListener()
  trackedFadeAxes.set(el, fadeAxis)
  const hasNativeRO =
    typeof ResizeObserver !== "undefined" && String(ResizeObserver).includes("[native code]")
  const job: OverflowJob = { el, update, last: null, fadeAxis, across: 0, wrapped: 0 }
  if (!hasNativeRO) {
    const run = () => {
      if (update) update((job.last = lookAt(job)))
      syncScrollFade(el, fadeAxis)
    }
    run()
    if (typeof ResizeObserver === "undefined") {
      return () => {
        trackedFadeAxes.delete(el)
      }
    }
    const resize = new ResizeObserver(run)
    resize.observe(el)
    for (const child of Array.from(el.children)) resize.observe(child)
    const mutation = new MutationObserver(() => {
      for (const child of Array.from(el.children)) resize.observe(child)
      run()
    })
    mutation.observe(el, { childList: true, subtree: deep, characterData: deep })
    return () => {
      trackedFadeAxes.delete(el)
      resize.disconnect()
      mutation.disconnect()
    }
  }
  overflowJobs.set(el, job)
  const ro = getSharedOverflowRO()!
  const observed = new Set<Element>([el])
  ro.observe(el)
  for (const child of Array.from(el.children)) {
    observed.add(child)
    ro.observe(child)
  }
  const mutation = new MutationObserver(() => {
    for (const child of Array.from(el.children)) {
      if (!observed.has(child)) {
        observed.add(child)
        ro.observe(child)
      }
    }
    scheduleOverflow(job)
  })
  mutation.observe(el, { childList: true, subtree: deep, characterData: deep })
  return () => {
    pendingOverflow.delete(job)
    overflowJobs.delete(el)
    trackedFadeAxes.delete(el)
    for (const target of observed) ro.unobserve?.(target)
    observed.clear()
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

/**
 * Runs `change`, which gives `el` another height at once, and keeps what is under `el` where it is
 * on screen when `el` reaches over the upper edge of the box it scrolls in. The browser does that
 * by itself for what is wholly above the edge; across it, it holds on to the part that changes.
 */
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
