"use client"

import * as React from "react"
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

const tokenCache = new Map<string, string>()
let tokenWatching = false

function watchTokens() {
  if (tokenWatching || typeof document === "undefined" || typeof MutationObserver === "undefined") return
  tokenWatching = true
  const clear = () => tokenCache.clear()
  new MutationObserver(clear).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  })
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of [...r.addedNodes, ...r.removedNodes]) {
        if (n instanceof HTMLStyleElement || (n instanceof HTMLLinkElement && n.rel === "stylesheet")) {
          clear()
          return
        }
      }
    }
  }).observe(document.head, { childList: true })
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", clear)
}

function readToken(el: Element, name: string) {
  if (typeof document !== "undefined") {
    watchTokens()
    const cached = tokenCache.get(name)
    if (cached !== undefined) return cached
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    if (tokenWatching) tokenCache.set(name, value)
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

function prefersReducedMotion(el: Element) {
  return el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
}

// Fades the element in from transparent on a kit spring (`effects-default` unless named).
function fadeIn(el: HTMLElement, spring = "effects-default") {
  const reduce = prefersReducedMotion(el)
  const timing = timingOf(el, reduce ? "effects-fast" : spring)
  if (!timing.duration) return undefined
  return el.animate({ opacity: ["0", getComputedStyle(el).opacity || "1"] }, timing)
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
    const before = lastHeight.current
    const after = height ? el.getBoundingClientRect().height : 0
    lastHeight.current = after
    if (typeof el.animate !== "function") return
    for (const a of running.current) a.cancel()
    running.current = []
    const fading = fade ? fadeIn(el) : undefined
    if (fading) running.current.push(fading)
    if (height && before != null && Math.abs(before - after) > 0.5 && !prefersReducedMotion(el)) {
      const timing = timingOf(el, "spatial-default")
      if (timing.duration) {
        const restore = holdClip(el)
        const grow = el.animate({ height: [`${before}px`, `${after}px`] }, timing)
        const finish = () => {
          running.current = running.current.filter((a) => a !== grow)
          restore()
        }
        grow.addEventListener("finish", finish)
        grow.addEventListener("cancel", finish)
        running.current.push(grow)
      }
    }
  }, [key, height, fade, ref])
}

// Fades the element out on effects.fast and holds it there until it is removed.
function fadeOut(el: HTMLElement) {
  const timing = timingOf(el, "effects-fast")
  if (!timing.duration) return undefined
  return el.animate({ opacity: [getComputedStyle(el).opacity || "1", "0"] }, { ...timing, fill: "forwards" })
}

// Grows (or, with `out`, shrinks) the element's height between 0 and its own, with its fade.
function heightTween(el: HTMLElement, out: boolean) {
  if (prefersReducedMotion(el)) return undefined
  const timing = timingOf(el, out ? "spatial-fast" : "spatial-default")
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
// `open` back on mid-exit cancels the exit.
function usePresence(ref: React.RefObject<HTMLElement | null>, open: boolean, o: Opts = {}) {
  // The first render never animates: nothing animates on load.
  const { height = false } = o
  const [mounted, setMounted] = React.useState(open)
  const first = React.useRef(true)
  const running = React.useRef<Animation[]>([])
  const leaving = React.useRef(false)
  if (open && !mounted) setMounted(true)
  React.useLayoutEffect(() => {
    const isFirst = first.current
    first.current = false
    const el = ref.current
    const wasLeaving = leaving.current
    leaving.current = false
    for (const a of running.current) a.cancel()
    running.current = []
    if (!el || typeof el.animate !== "function") {
      if (!open && mounted) setMounted(false)
      return
    }
    if (open) {
      // Back on mid-exit: the exit is cancelled and the element is simply there again.
      if (isFirst || wasLeaving) return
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
 * Base UI panel classes for a fade-through between sibling panels (tabs, dock tabs): the old panel
 * fades out on effects.fast and the new one starts fading in half that time later, on
 * effects.default, so the two texts never show at once at any strength (no double image). Under
 * reduced motion the new one does not wait.
 */
const panelFadeThrough: string =
  "transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) delay-[calc(var(--duration-spring-effects-fast)/2)] motion-reduce:delay-0 data-starting-style:opacity-0 data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:delay-0 data-ending-style:duration-(--duration-spring-effects-fast) data-ending-style:ease-(--ease-spring-effects-fast)"

// For a dialog's `open`: a dialog that mounts already open (`{x && <Dialog open />}`) opens a
// moment after it mounts, before the first paint, so Base UI plays its enter as for any open.
function useOpenAfterMount(open: boolean | undefined) {
  const [ready, setReady] = React.useState(() => !open)
  React.useLayoutEffect(() => {
    if (!ready) setReady(true)
  }, [ready])
  return ready || !open ? open : false
}

export { holdClip, useOpenAfterMount, useSwapAnimation, usePresence, useLeavePlace, timingOf, fadeIn, fadeOut, panelFadeThrough }
