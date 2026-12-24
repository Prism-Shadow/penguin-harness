"use client"

import * as React from "react"
import { ensureStyleWatch, getReducedMotionQuery, hasNativeRAF, onStyleChange } from "./env"
import { flushSync } from "react-dom"

/*
 * Presence for a swap inside a box that stays (DESIGN.md §Motion): when `key` changes, the box's
 * new contents fade in on effects.default and, with `height`, the box grows or shrinks from its old
 * height on spatial.default instead of jumping. What left the box goes at once, under the incoming
 * fade, so nothing is drawn twice. It runs on the Web Animations API with the kit's spring tokens
 * read from the stylesheet (`--duration-spring-*`, `--ease-spring-*`), so no timing is written
 * here. Under `prefers-reduced-motion` the height jumps and only the fade stays, on effects.fast.
 * The first render never animates.
 */

type Opts = {
  // Also animate the height: a swap from the old height, a presence from and to 0.
  height?: boolean
  // Swap: set `false` to animate only the height (text opening to its full length).
  fade?: boolean
}

// The tokens read when a motion starts, warmed together.
const MOTION_TOKENS = [
  "--duration-spring-effects-fast",
  "--ease-spring-effects-fast",
  "--duration-spring-effects-through",
  "--ease-spring-effects-through",
  "--duration-spring-effects-default",
  "--ease-spring-effects-default",
  "--duration-spring-spatial-fast",
  "--ease-spring-spatial-fast",
  "--duration-spring-spatial-default",
  "--ease-spring-spatial-default",
] as const

const tokenCache = new Map<string, string>()
let tokenListening = false
let tokenWarmQueued = false

function warmTokens() {
  if (typeof document === "undefined" || !document.documentElement) return
  const cs = getComputedStyle(document.documentElement)
  for (const name of MOTION_TOKENS) {
    tokenCache.set(name, cs.getPropertyValue(name).trim())
  }
}

function scheduleTokenWarm() {
  if (tokenWarmQueued || typeof requestAnimationFrame !== "function") return
  tokenWarmQueued = true
  requestAnimationFrame(() => {
    tokenWarmQueued = false
    if (tokenCache.size === 0) warmTokens()
  })
}

function watchTokens(): boolean {
  if (!ensureStyleWatch()) return false
  if (!tokenListening) {
    tokenListening = true
    onStyleChange(() => {
      tokenCache.clear()
      scheduleTokenWarm()
    })
  }
  return true
}

if (typeof window !== "undefined" && typeof document !== "undefined" && hasNativeRAF()) {
  // Pre-warm spring tokens on a clean idle frame after boot so the first dialog/dock/presence
  // mount never forces a full-document UpdateLayoutTree inside useLayoutEffect.
  watchTokens()
  scheduleTokenWarm()
}

function readToken(el: Element, name: string) {
  if (typeof document !== "undefined") {
    const watching = watchTokens()
    const cached = tokenCache.get(name)
    if (cached !== undefined) return cached
    const cs = getComputedStyle(document.documentElement)
    const value = cs.getPropertyValue(name).trim()
    if (watching) {
      tokenCache.set(name, value)
      for (const token of MOTION_TOKENS) {
        if (!tokenCache.has(token)) tokenCache.set(token, cs.getPropertyValue(token).trim())
      }
    }
    return value
  }
  return getComputedStyle(el).getPropertyValue(name).trim()
}

function toMs(value: string) {
  const n = parseFloat(value)
  if (Number.isNaN(n)) return 0
  return value.endsWith("ms") ? n : n * 1000
}

// Clips the element's overflow while a height tween runs, and returns the release. Holds are
// counted, so a tween cancelled and replaced in the same frame (whose `cancel` event lands later)
// does not drop the clip of the tween that replaced it.
const clips = new WeakMap<HTMLElement, { n: number; overflow: string }>()
function holdClip(el: HTMLElement) {
  const hold = clips.get(el) ?? { n: 0, overflow: el.style.overflow }
  if (!hold.n) el.style.overflow = "clip"
  hold.n++
  clips.set(el, hold)
  let done = false
  return () => {
    if (done) return
    done = true
    if (--hold.n) return
    el.style.overflow = hold.overflow
    clips.delete(el)
  }
}

// The kit spring `family-speed` as Web Animations timing, from the CSS tokens.
function timingOf(el: Element, name: string): KeyframeAnimationOptions {
  return {
    duration: toMs(readToken(el, `--duration-spring-${name}`)),
    easing: readToken(el, `--ease-spring-${name}`) || "ease-out",
  }
}

// A layout change's timing: the theme pack's lane when it sets one (`--motion-layout-*` opening,
// `--motion-exit-*` closing, theme-pack.css), else the kit spring named.
function laneTiming(el: Element, lane: "layout" | "exit", spring: string): KeyframeAnimationOptions {
  const d = readToken(el, `--motion-${lane}-duration`)
  return d ? { duration: toMs(d), easing: readToken(el, `--motion-${lane}-ease`) || "ease-out" } : timingOf(el, spring)
}

function prefersReducedMotion(el: Element) {
  const reducedQuery = getReducedMotionQuery()
  if (reducedQuery && el.ownerDocument === document) return reducedQuery.matches
  return el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
}

// Fades the element in from transparent on a kit spring (`effects-default` unless named).
// Uses an implicit final keyframe (WAAPI neutral keyframe) so the browser resolves the element's
// underlying opacity during its normal style pass without forcing synchronous getComputedStyle().
function fadeIn(el: Element, spring = "effects-default") {
  const reduce = prefersReducedMotion(el)
  const timing = timingOf(el, reduce ? "effects-fast" : spring)
  if (!timing.duration) return undefined
  return el.animate([{ opacity: 0, offset: 0 }], timing)
}

// The element's own height, read while the layout around it is held open below it. Read plainly, a
// shorter element makes the page shorter in that very layout, and a scroller resting at its end
// loses its place there, before the glide has given the height back.
function heldHeight(el: HTMLElement, before: number) {
  const margin = el.style.marginBottom
  const hold = before + 64
  el.style.marginBottom = `${hold}px`
  const { height, bottom } = el.getBoundingClientRect()
  const squeezed = givesWay(el, bottom + hold)
  el.style.marginBottom = margin
  return squeezed ? el.getBoundingClientRect().height : height
}

// Whether the element stands in a flex or grid box too short for what is held open down to `end`. Such
// a box is as tall as something else makes it, so the hold takes its room from an element that fills
// it (a panel in a dock), down to nothing. Nor can that element make the page shorter: its height is
// read plainly. In a box that scrolls it can, and there it is held as everywhere else.
function givesWay(el: HTMLElement, end: number) {
  const box = el.parentElement
  if (!box) return false
  const { display, overflowY } = getComputedStyle(box)
  if (!/flex|grid/.test(display) || /auto|scroll/.test(overflowY)) return false
  return end > box.getBoundingClientRect().bottom + 1 || box.scrollHeight > box.clientHeight + 1
}

function useSwapAnimation(
  ref: React.RefObject<HTMLElement | null>,
  key: unknown,
  o: Opts = {}
) {
  const { height = false, fade = true } = o
  const lastKey = React.useRef(key)
  const lastHeight = React.useRef<number | null>(null)
  const running = React.useRef<Animation[]>([])
  const growing = React.useRef<Animation | undefined>(undefined)
  React.useEffect(() => {
    if (!height || typeof ResizeObserver === "undefined") return
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      if (running.current.length > 0) return
      const entry = entries?.[0]
      const h = entry
        ? (entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect?.height ?? el.getBoundingClientRect().height)
        : el.getBoundingClientRect().height
      if (h > 0) lastHeight.current = h
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [height, ref])
  // Holds the old height until the effect below has measured the new one. React runs this before any
  // layout effect of the update: one elsewhere on the page that reads the layout would find the page
  // shorter, and a scroller resting at its end would lose its place.
  const held = React.useRef<string | null>(null)
  React.useInsertionEffect(() => {
    const el = ref.current
    if (!height || !el || lastHeight.current == null || Object.is(lastKey.current, key)) return
    held.current ??= el.style.height
    el.style.height = `${lastHeight.current}px`
  }, [key, height, ref])
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const changed = !Object.is(lastKey.current, key)
    lastKey.current = key
    if (!changed) {
      if (height && typeof ResizeObserver === "undefined") {
        lastHeight.current = el.getBoundingClientRect().height
      }
      return
    }
    // A change that lands mid-glide goes on from the height drawn, read before the glide is dropped.
    const gliding = height && growing.current?.playState === "running"
    const before = gliding ? el.getBoundingClientRect().height : lastHeight.current
    for (const a of running.current) a.cancel()
    running.current = []
    growing.current = undefined
    if (held.current !== null) el.style.height = held.current
    held.current = null
    const after = !height ? 0 : before == null ? el.getBoundingClientRect().height : heldHeight(el, before)
    lastHeight.current = after
    if (typeof el.animate !== "function") return
    const fading = fade ? fadeIn(el) : undefined
    if (fading) running.current.push(fading)
    const grow = height && before != null ? tweenHeight(el, before, after) : undefined
    if (grow) {
      growing.current = grow
      const finish = () => {
        running.current = running.current.filter((a) => a !== grow)
      }
      grow.addEventListener("finish", finish)
      grow.addEventListener("cancel", finish)
      running.current.push(grow)
    }
  }, [key, height, fade, ref])
}

// Grows or shrinks the element from height `from` to `to` on spatial.default, its overflow clipped
// while it runs. Nothing under reduced motion, or for a change under half a pixel.
function tweenHeight(el: HTMLElement, from: number, to: number) {
  if (Math.abs(from - to) <= 0.5 || prefersReducedMotion(el)) return undefined
  const timing = timingOf(el, "spatial-default")
  if (!timing.duration) return undefined
  const restore = holdClip(el)
  const a = el.animate({ height: [`${from}px`, `${to}px`] }, timing)
  a.addEventListener("finish", restore)
  a.addEventListener("cancel", restore)
  return a
}

// An element (null for none) whose content changes its height (a popover that grows a section) glides
// to the new height instead of jumping. Its content is laid out at the final size from the first
// frame; only the box moves. A change that lands mid-glide is picked up when the glide ends.
function useHeightTween(el: HTMLElement | null) {
  React.useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return
    let last = 0
    let run: Animation | undefined
    const check = () => {
      if (run) return
      const h = el.offsetHeight
      if (last && h) run = tweenHeight(el, last, h)
      last = h
      run?.addEventListener("finish", () => {
        run = undefined
        check()
      })
    }
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => {
      ro.disconnect()
      run?.cancel()
    }
  }, [el])
}

// Fades the element out on a kit spring (`effects-fast` unless named; `effects-through` where
// something else fades in at its place) and holds it there until it is removed.
function fadeOut(el: Element, spring = "effects-fast") {
  const timing = timingOf(el, spring)
  if (!timing.duration) return undefined
  return el.animate([{ opacity: 0, offset: 1 }], { ...timing, fill: "forwards" })
}

// Grows (or, with `out`, shrinks) the element's height between 0 and its own, with its fade.
// Height is a layout change, so it takes the theme pack's lanes (opening on its layout timing,
// closing on its exit timing), the kit springs where the pack sets none.
function heightTween(el: HTMLElement, out: boolean) {
  if (prefersReducedMotion(el)) return undefined
  const timing = out ? laneTiming(el, "exit", "spatial-fast") : laneTiming(el, "layout", "spatial-default")
  if (!timing.duration) return undefined
  const h = `${el.getBoundingClientRect().height}px`
  const restore = holdClip(el)
  const a = el.animate({ height: out ? [h, "0px"] : ["0px", h] }, { ...timing, fill: out ? "forwards" : "none" })
  a.addEventListener("finish", restore)
  a.addEventListener("cancel", restore)
  return a
}



// Keeps a conditionally shown element mounted while it leaves (DESIGN.md §Motion, presence):
// render the element while `mounted` is true and give it `ref`. It fades in on effects.default
// when `open` turns true and fades out on effects.fast before it unmounts; with `height`, it also
// opens and closes on its height so the content around it glides instead of jumping. Turning
// `open` back on mid-exit turns it around from where it is drawn, height and fade.
function usePresence(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  o: Opts & { instant?: boolean } = {}
) {
  // The first render never animates: nothing animates on load.
  const { height = false, instant = false } = o
  const instantRef = React.useRef(instant)
  instantRef.current = instant
  const [mounted, setMounted] = React.useState(open)
  // The `open` the last run of the effect saw: only a change of it animates, so neither the first
  // render nor StrictMode's second run of a mount's effect moves anything.
  const seen = React.useRef<boolean | null>(null)
  const running = React.useRef<Animation[]>([])
  const leaving = React.useRef(false)
  if (open && !mounted) setMounted(true)
  React.useLayoutEffect(() => {
    const isFirst = seen.current === null || seen.current === open
    seen.current = open
    const el = ref.current
    const wasLeaving = leaving.current
    leaving.current = false
    // Where a leave was drawn this frame, read before its animations are cancelled.
    const from = wasLeaving && open && el ? [el.getBoundingClientRect().height, getComputedStyle(el).opacity] : null
    for (const a of running.current) a.cancel()
    running.current = []
    // `instant`: this change is a state restored, not an event, and is not animated at all; nor
    // is one nobody can see (the element is not rendered: a hidden page).
    if (!el || typeof el.animate !== "function" || instantRef.current || !el.getClientRects().length) {
      if (!open && mounted) setMounted(false)
      return
    }
    if (open) {
      if (isFirst) return
      if (from) {
        // Back on mid-exit: from the frame drawn, not from where the element rests.
        const h = el.getBoundingClientRect().height
        const anims = [el.animate({ opacity: [from[1] as string, "1"] }, timingOf(el, "effects-default"))]
        if (height && !prefersReducedMotion(el)) {
          const release = holdClip(el)
          const grow = el.animate({ height: [`${from[0]}px`, `${h}px`] }, laneTiming(el, "layout", "spatial-default"))
          grow.onfinish = grow.oncancel = release
          anims.push(grow)
        }
        running.current = anims
        return
      }
      const anims = [fadeIn(el), height ? heightTween(el, false) : undefined].filter(Boolean) as Animation[]
      running.current = anims
      return
    }
    if (!mounted) return
    const anims = [fadeOut(el), height ? heightTween(el, true) : undefined].filter(Boolean) as Animation[]
    running.current = anims
    leaving.current = true
    if (!anims.length) {
      setMounted(false)
      return
    }
    let cancelled = false
    void Promise.all(anims.map((a) => a.finished)).then(
      () => {
        // In the same frame the fade ends, not a render later (which a busy page can delay).
        if (!cancelled) flushSync(() => setMounted(false))
      },
      () => {}
    )
    return () => {
      cancelled = true
    }
  }, [open, mounted, height])
  return mounted
}

// For a Base UI panel that cross-fades with its sibling (tabs, dock tabs): a `style` resolver that
// lifts the leaving panel (`transitionStatus: "ending"`) out of the flow at the place it last had,
// so it fades out over the incoming panel instead of stacking above or below it. Give the panel
// `ref` and its parent `position: relative`.
function useLeavePlace(ref: React.RefObject<HTMLElement | null>, style: unknown) {
  const place = React.useRef<React.CSSProperties | null>(null)
  const resolve = (state: object) => {
    const own = (typeof style === "function" ? style(state) : style) as React.CSSProperties | undefined
    if ((state as { transitionStatus?: string }).transitionStatus !== "ending") {
      place.current = null
      return own
    }
    const el = ref.current
    // Read while the panel still sits in the flow: this render comes before the commit that
    // shows the next panel.
    if (!place.current && el) {
      place.current = { position: "absolute", top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight }
    }
    return { ...own, ...place.current }
  }
  return resolve
}

/*
 * Base UI panel classes for a fade-through between sibling panels (tabs, dock tabs): both fades
 * start on the same frame, the new panel's on effects.default and the old one's on the much
 * shorter effects.through, so the panels answer at once and no frame shows two texts. Under
 * reduced motion the kit's jump cuts from one to the other.
 */
const panelFadeThrough: string =
  "transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) data-starting-style:opacity-0 data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-(--duration-spring-effects-through) data-ending-style:ease-(--ease-spring-effects-through)"

// For a dialog's `open`: a dialog that mounts already open (`{x && <Dialog open />}`) opens a
// moment after it mounts, before the first paint, so Base UI plays its enter as for any open.
function useOpenAfterMount(open: boolean | undefined) {
  const [ready, setReady] = React.useState(() => !open)
  React.useLayoutEffect(() => {
    if (!ready) setReady(true)
  }, [ready])
  return ready || !open ? open : false
}

export { holdClip, laneTiming, prefersReducedMotion, useHeightTween, useOpenAfterMount, useSwapAnimation, usePresence, useLeavePlace, timingOf, fadeIn, fadeOut, panelFadeThrough }
