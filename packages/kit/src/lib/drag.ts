"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { prefersReducedMotion, timingOf } from "./presence"

/*
 * Dragging, for everything in the product that a person moves by hand: a card in a grid, a row in a
 * list, a tab, a ticket. It runs on pointer events, not on the browser's drag and drop: the picture
 * that browser makes is cut out of the page, with whatever lies beside the thing in it.
 *
 * - The picture is the thing alone, drawn as it looks at rest, rounded, over a soft shadow. It lifts
 *   under the pointer and follows it at once. Let go, it glides to where the thing now stands, or
 *   into what it was dropped on; Escape takes it home.
 * - The thing it is a picture of carries `data-lifted` until then: its place, drawn quiet.
 * - A mouse or a pen lifts by moving a few pixels, so a press that stays put is still a click. A
 *   finger lifts by holding still, and only where `touch` is set: moving first scrolls the page.
 * - Held near the edge of something that scrolls, that scrolls, in both directions; the wheel works too.
 *
 * `useDrag` knows nothing of lists: what is under the pointer and what a drop there means is the
 * caller's. `DragRoom` (drag-room.ts) is the helper for a sorted list or grid that makes room.
 */

/** How far, in px, a pressed mouse moves before it drags; under it the press is a click. */
const SLOP = 6
/** How long, in ms, a finger holds a thing still before it lifts. */
const HOLD = 350
/** How long, in ms, the click of a release is waited for. */
const GUARD = 600
/** The band along a scroller's edge that scrolls it, and the most it scrolls in a frame, in px. */
const BAND = 48
const STEP = 16

export interface DragSource<T> {
  /** What is dragged: it carries `data-lifted` meanwhile, and Escape brings the picture back to it. */
  element: HTMLElement
  item: T
  /** The part of it the picture shows, when that is not all of it. */
  picture?: HTMLElement | null
}

export interface DragOver<T> extends DragSource<T> {
  x: number
  y: number
  /** The topmost element under the pointer. */
  target: Element | null
}

/** Where the picture goes when it is let go: the element it becomes, or one it goes into. */
export type DragSettle = HTMLElement | { into: Element } | null | undefined | void

export interface DragOptions<T> {
  /** What a press on `target` would drag; null for nothing. */
  sourceAt: (target: Element) => DragSource<T> | null
  onStart?: (over: DragOver<T>) => void
  /** The pointer moved, or what lies under it did (a scroll). */
  onMove?: (over: DragOver<T>) => void
  /**
   * It was let go. State set here is on the page before this returns. The answer says where the
   * picture goes; without one it goes to `element` where that stands now.
   */
  onDrop?: (over: DragOver<T>) => (() => DragSettle) | void
  /** The drag is over, dropped (after `onDrop`) or not: take the marks away. */
  onEnd?: (source: DragSource<T>, dropped: boolean) => void
  /** Lets a finger lift a thing by holding it. It needs `areaRef` on the area. */
  touch?: boolean
  /** Moves the picture up and down only, as a list's row does. */
  axis?: "y"
}

/** What `useDrag` gives the area: its handlers, a ref for `touch`, and a way to call the drag off. */
export interface DragHandlers {
  props: { onPointerDown: (event: React.PointerEvent) => void }
  areaRef: (area: HTMLElement | null) => (() => void) | undefined
  cancel: () => void
}

/** How far to scroll this frame with the pointer at `at` on one axis of a box: 0 outside its bands. */
export function edgeScrollStep(at: number, start: number, end: number): number {
  if (end - start <= BAND * 2) return 0
  const depth = (into: number) => Math.ceil(Math.min(1, into / BAND) * STEP)
  if (at < start + BAND) return -depth(start + BAND - at)
  if (at > end - BAND) return depth(at - end + BAND)
  return 0
}

/** The nearest box round `from` that scrolls along `axis`. */
function scrollerOf(from: Element | null, axis: "x" | "y"): Element | null {
  for (let el = from; el; el = el.parentElement) {
    const room = axis === "x" ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight
    if (!room) continue
    const style = getComputedStyle(el)
    if (/auto|scroll/.test(axis === "x" ? style.overflowX : style.overflowY)) return el
  }
  return null
}

/** Where an element stands, and how large, once the motions running on it have ended. */
export function restRect(el: Element): DOMRect {
  const box = el.getBoundingClientRect()
  const { transform, translate, scale } = getComputedStyle(el)
  // A pressed card is a little smaller, round its middle.
  const size = parseFloat(scale) || 1
  const [width, height] = [box.width / size, box.height / size]
  let x = box.x + (box.width - width) / 2
  let y = box.y + (box.height - height) / 2
  if (transform && transform !== "none") {
    const m = new DOMMatrix(transform)
    x -= m.e
    y -= m.f
  }
  if (translate && translate !== "none") {
    const [dx, dy = 0] = translate.split(" ").map(parseFloat)
    x -= dx!
    y -= dy
  }
  return new DOMRect(x, y, width, height)
}

/** The picture: a copy of the thing, alone, on a layer over the page that takes every hover. */
class Picture {
  readonly layer = document.createElement("div")
  private readonly box = document.createElement("div")
  private readonly home: DOMRect
  private at = { x: 0, y: 0 }

  constructor(
    source: HTMLElement,
    private readonly held: { x: number; y: number },
    private readonly axis: "y" | undefined
  ) {
    this.home = restRect(source)
    const style = getComputedStyle(source)
    this.layer.className = "pk-drag-layer"
    this.layer.setAttribute("aria-hidden", "true")
    const { box, home } = this
    box.className = "pk-drag-picture"
    box.inert = true
    Object.assign(box.style, {
      width: `${home.width}px`,
      height: `${home.height}px`,
      transformOrigin: `${held.x - home.x}px ${held.y - home.y}px`,
      borderRadius: style.borderRadius,
      font: style.font,
      letterSpacing: style.letterSpacing,
      color: style.color,
    })
    // What is see-through on its page is not on this layer, over other things.
    if (/transparent|rgba|\//.test(style.backgroundColor)) box.dataset.ground = ""
    const copy = source.cloneNode(true) as HTMLElement
    for (const node of [copy, ...copy.querySelectorAll("[id], [data-testid]")]) {
      node.removeAttribute("id")
      node.removeAttribute("data-testid")
    }
    box.append(copy)
    this.layer.append(box)
    this.follow(held.x, held.y)
    document.body.append(this.layer)
  }

  follow(x: number, y: number) {
    this.at = {
      x: this.home.x + (this.axis === "y" ? 0 : x - this.held.x),
      y: this.home.y + y - this.held.y,
    }
    this.box.style.translate = `${this.at.x}px ${this.at.y}px`
  }

  /** Lets go: the picture glides to `to` and is taken away as it arrives. */
  settle(to: DragSettle, done: () => void) {
    // It no longer covers the page: the next press is the page's.
    this.layer.dataset.settling = ""
    const into = to && "into" in to ? to.into : null
    const goal = into ?? (to as HTMLElement | null)
    const end = () => {
      this.layer.remove()
      done()
    }
    if (!goal?.isConnected || prefersReducedMotion(this.box) || !this.box.animate) return end()
    const { x, y, width, height } = restRect(goal)
    if (!width || !height) return end()
    const { home, held, at } = this
    // Into something it shrinks round the point it is held by, to that thing's middle.
    const place = into ? { x: x + width / 2 - (held.x - home.x), y: y + height / 2 - (held.y - home.y) } : { x, y }
    const timing = timingOf(this.box, into ? "effects-default" : "spatial-default")
    if (!timing.duration) return end()
    const run = this.box.animate(
      {
        translate: [`${at.x}px ${at.y}px`, `${place.x}px ${place.y}px`],
        scale: [getComputedStyle(this.box).scale, into ? "0.3" : "1"],
        ...(into && { opacity: [1, 0] }),
      },
      { ...timing, fill: "forwards" }
    )
    this.finish = () => {
      this.finish = null
      run.cancel()
      end()
    }
    run.onfinish = () => this.finish?.()
  }
  /** Ends a glide that is still running. */
  finish: (() => void) | null = null

  remove() {
    if (this.finish) this.finish()
    else this.layer.remove()
  }
}

/** The one press an area follows, and the drag it becomes. */
class Drag<T> {
  private source: DragSource<T> | null = null
  private picture: Picture | null = null
  private settling: Picture | null = null
  private lifted = false
  private start = { x: 0, y: 0 }
  private at = { x: 0, y: 0 }
  private pointer = -1
  private hold: ReturnType<typeof setTimeout> | undefined
  private frame = 0
  private stop: (() => void) | null = null
  private scrollers: { target: Element | null; boxes: { axis: "x" | "y"; box: Element | null }[] } | null = null

  constructor(private readonly options: () => DragOptions<T>) {}

  private over(): DragOver<T> {
    const { x, y } = this.at
    const layer = this.picture?.layer
    const under = document.elementsFromPoint?.(x, y) ?? []
    return { ...this.source!, x, y, target: under.find((el) => !layer?.contains(el)) ?? null }
  }

  down = (event: React.PointerEvent) => {
    const options = this.options()
    const { target, pointerType } = event
    const touch = pointerType === "touch"
    // Control and a click is the menu's on a Mac.
    if (!event.isPrimary || event.button !== 0 || event.ctrlKey || (touch && !options.touch)) return
    if (!(target instanceof Element) || target.closest("input, textarea, select, [contenteditable=true]")) return
    this.cancel()
    this.settling?.remove()
    const source = options.sourceAt(target)
    if (!source) return
    this.source = source
    this.pointer = event.pointerId
    this.start = this.at = { x: event.clientX, y: event.clientY }
    if (touch) this.hold = setTimeout(this.lift, HOLD)
    const hear = new AbortController()
    const on = (type: string, listener: (event: never) => void) =>
      window.addEventListener(type, listener as EventListener, { capture: true, signal: hear.signal })
    on("pointermove", (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return
      // The button was let go where this page could not hear it, such as over a system dialog.
      if (!touch && e.buttons === 0) return this.callOff(true)
      this.at = { x: e.clientX, y: e.clientY }
      if (this.lifted) return this.move()
      if (Math.abs(e.clientX - this.start.x) <= SLOP && Math.abs(e.clientY - this.start.y) <= SLOP) return
      // A finger that moves before it lifted a thing scrolls the page.
      if (touch) return this.end()
      this.lift()
      this.move()
    })
    on("pointerup", (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return
      if (!this.lifted) return this.end()
      this.at = { x: e.clientX, y: e.clientY }
      this.drop()
    })
    on("pointercancel", (e: PointerEvent) => e.pointerId === this.pointer && this.callOff(true))
    on("blur", (e: Event) => e.target === e.currentTarget && this.cancel())
    on("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !this.lifted) return
      e.preventDefault()
      e.stopPropagation()
      this.cancel()
    })
    // A link or a picture inside would start the browser's own drag, a long press its menu.
    on("dragstart", (e: Event) => e.preventDefault())
    on("contextmenu", (e: Event) => (this.lifted ? e.preventDefault() : this.end()))
    this.stop = () => hear.abort()
  }

  private lift = () => {
    clearTimeout(this.hold)
    const source = this.source!
    // Text the press began to select on its way.
    getSelection()?.removeAllRanges()
    this.picture = new Picture(source.picture ?? source.element, this.start, this.options().axis)
    this.picture.layer.addEventListener("wheel", this.wheel, { passive: true })
    this.lifted = true
    source.element.dataset.lifted = ""
    this.options().onStart?.(this.over())
  }

  private move() {
    this.picture!.follow(this.at.x, this.at.y)
    const over = this.over()
    this.options().onMove?.(over)
    this.scroll(over.target)
  }

  private wheel = (event: WheelEvent) => {
    const { target } = this.over()
    const [x, y] = [scrollerOf(target, "x"), scrollerOf(target, "y")]
    if (x) x.scrollLeft += event.deltaX
    if (y) y.scrollTop += event.deltaY
    if (x || y) this.move()
  }

  /** The boxes that scroll what is under the pointer and what the thing came from, found once per target. */
  private scrollersOf(target: Element | null) {
    if (this.scrollers?.target !== target) {
      const from = [target, this.source!.element]
      const boxes = from.flatMap((el) => (["x", "y"] as const).map((axis) => ({ axis, box: scrollerOf(el, axis) })))
      this.scrollers = { target, boxes: boxes.filter(({ box }) => box !== null) }
    }
    return this.scrollers!.boxes
  }

  /** Scrolls what the thing is held at the edge of, and goes on doing so each frame it is held there. */
  private scroll = (target: Element | null) => {
    cancelAnimationFrame(this.frame)
    const { x, y } = this.at
    for (const { axis, box } of this.scrollersOf(target)) {
      const r = box === document.documentElement ? new DOMRect(0, 0, innerWidth, innerHeight) : box!.getBoundingClientRect()
      const across = axis === "x" ? y >= r.top && y <= r.bottom : x >= r.left && x <= r.right
      const step = across && (axis === "x" ? edgeScrollStep(x, r.left, r.right) : edgeScrollStep(y, r.top, r.bottom))
      if (!step) continue
      this.frame = requestAnimationFrame(() => {
        const side = axis === "x" ? "scrollLeft" : "scrollTop"
        const before = box![side]
        box![side] += step
        // At its end it stops, until the pointer moves again.
        if (box![side] !== before) this.move()
      })
      return
    }
  }

  private drop() {
    const over = this.over()
    const picture = this.picture!
    // Over before the drop is told: it may take the area off the page, which would call the drag off.
    this.end()
    let settle: DragSettle | (() => DragSettle) = over.element
    flushSync(() => {
      settle = this.options().onDrop?.(over) ?? over.element
    })
    this.finish(over, picture, true, typeof settle === "function" ? (settle as () => DragSettle)() : settle)
    this.swallowClick(true)
  }

  /** The press or the drag ends with nothing dropped; the picture goes home. */
  cancel = () => this.callOff(false)

  /** `released`: the button or the finger is up already, and no release follows. */
  private callOff(released: boolean) {
    const { source, picture } = this
    this.end()
    if (!source || !picture) return
    this.finish(source, picture, false, source.element)
    this.swallowClick(released)
  }

  private finish(source: DragSource<T>, picture: Picture, dropped: boolean, to: DragSettle) {
    this.options().onEnd?.(source, dropped)
    this.settling = picture
    picture.settle(to, () => {
      if (this.settling === picture) this.settling = null
      delete source.element.dataset.lifted
    })
  }

  /** The click the browser makes of the release is no click on what lies there, however late that is. */
  private swallowClick(released: boolean) {
    const hear = new AbortController()
    const quiet = { capture: true, signal: hear.signal }
    const release = () => setTimeout(() => hear.abort(), GUARD)
    window.addEventListener("click", (e) => (e.preventDefault(), e.stopPropagation(), hear.abort()), quiet)
    window.addEventListener("pointerdown", () => hear.abort(), quiet)
    // A key's click is meant, but Escape, held down, still belongs to the drag it ended.
    window.addEventListener("keydown", (e) => e.key !== "Escape" && hear.abort(), quiet)
    if (released) release()
    else window.addEventListener("pointerup", release, { ...quiet, once: true })
  }

  private end() {
    clearTimeout(this.hold)
    cancelAnimationFrame(this.frame)
    this.stop?.()
    this.stop = null
    this.source = null
    this.picture = null
    this.scrollers = null
    this.lifted = false
  }

  /** While a finger drags a thing it does not scroll the page. */
  area = (area: HTMLElement | null): (() => void) | undefined => {
    if (!area || !this.options().touch) return undefined
    const keep = (event: TouchEvent) => {
      if (this.lifted && event.cancelable) event.preventDefault()
    }
    // There for as long as the area is: a browser settles at the touch's start whether it may scroll.
    area.addEventListener("touchmove", keep, { passive: false })
    return () => area.removeEventListener("touchmove", keep)
  }
}

/**
 * Drags what `sourceAt` names inside one area: spread `props` on the element round all the things
 * (one set for any number of them; a portal's inside it are heard too).
 */
export function useDrag<T>(options: DragOptions<T>): DragHandlers {
  const latest = React.useRef(options)
  latest.current = options
  const [drag] = React.useState(() => new Drag<T>(() => latest.current))
  // A picture on its way to its place is left to arrive, wherever the area has gone.
  React.useEffect(() => drag.cancel, [drag])
  return React.useMemo(
    () => ({ props: { onPointerDown: drag.down }, areaRef: drag.area, cancel: drag.cancel }),
    [drag]
  )
}
