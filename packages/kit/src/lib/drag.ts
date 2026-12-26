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
/** How long, in ms, the click of a finger's release may take. A mouse's comes in the release's own task. */
const TAP = 600
/** The band along a scroller's edge that scrolls it, and the most it scrolls in a frame, in px. */
const BAND = 48
const STEP = 16

export interface DragSource<T> {
  /** What is dragged: it carries `data-lifted` meanwhile, and Escape brings the picture back to it. */
  element: HTMLElement
  item: T
  /** The part of it the picture shows, when that is not all of it. */
  picture?: HTMLElement | null
  /** The part of it that is drawn as the empty place, and carries `data-lifted`, when that is not all of it. */
  place?: HTMLElement | null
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
  /** What it goes into if it is let go here; null for a place of its own, the one it shows. */
  goesInto?: (over: DragOver<T>) => Element | null | undefined
  /**
   * It was let go. The picture is on its way already, to what `goesInto` names or to the place the
   * thing shows, and this is told a frame later, so neither waits for the other; sooner where the
   * next press, a key or the page's end would come first. State set here is on the page before this
   * returns. The answer says where the thing stands then, when that is another place.
   */
  onDrop?: (over: DragOver<T>) => (() => DragSettle) | void
  /** The drag is over, dropped (after `onDrop`) or not: take the marks away. */
  onEnd?: (source: DragSource<T>, dropped: boolean) => void
  /** Lets a finger lift a thing by holding it. It needs `areaRef` on the area. */
  touch?: boolean
  /** Moves the picture up and down only, as a list's row does. */
  axis?: "y"
  /** Whether it is worth scrolling `box` further up or down (`step`) for it; always, unless this says no. */
  scrolls?: (box: DOMRect, step: number) => boolean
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
export function scrollerOf(from: Element | null, axis: "x" | "y"): Element | null {
  for (let el = from; el; el = el.parentElement) {
    const room = axis === "x" ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight
    if (!room) continue
    const style = getComputedStyle(el)
    if (/auto|scroll/.test(axis === "x" ? style.overflowX : style.overflowY)) return el
  }
  return null
}

const shiftOf = (translate: string) => {
  const [x, y] = translate.split(" ").map(parseFloat)
  return { x: x || 0, y: y || 0 }
}

/** How far an element is drawn from its place on the page now. */
function shiftNow({ translate, transform }: CSSStyleDeclaration) {
  const { x, y } = shiftOf(translate)
  const m = transform && transform !== "none" ? new DOMMatrix(transform) : { e: 0, f: 0 }
  return { x: x + m.e, y: y + m.f }
}

/**
 * Where an element stands, and how large, once the motions running on it have ended, and on what
 * holds it up to `within`: a picture that is a part of a row moves with that row.
 */
export function restRect(el: Element, within: Element = el): DOMRect {
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  // A pressed card is a little smaller, round its middle.
  const size = parseFloat(style.scale) || 1
  const [width, height] = [box.width / size, box.height / size]
  let x = box.x + (box.width - width) / 2
  let y = box.y + (box.height - height) / 2
  for (let at: Element | null = el; at; at = at === within ? null : at.parentElement) {
    const shift = shiftNow(at === el ? style : getComputedStyle(at))
    x -= shift.x
    y -= shift.y
  }
  return new DOMRect(x, y, width, height)
}

/** Where a dragged thing's empty place is on its way to: a list that made room moved it there. */
function placeOf({ element, picture }: DragSource<unknown>): DOMRect {
  const { x, y, width, height } = restRect(picture ?? element, element)
  const then = shiftOf(element.style.translate)
  return new DOMRect(x + then.x, y + then.y, width, height)
}

const placed = ({ place, element }: DragSource<unknown>) => place ?? element

/** The picture: a copy of the thing, alone, on a layer over the page that takes every hover. */
class Picture {
  readonly layer = document.createElement("div")
  private readonly box = document.createElement("div")
  private home!: DOMRect
  private held = { x: 0, y: 0 }
  private at = { x: 0, y: 0 }
  private goal = { x: 0, y: 0 }
  private run: Animation | null = null

  /** Copied at the press where it can be, so the frame it lifts in has only to show it. */
  constructor(
    private readonly source: HTMLElement,
    private readonly axis: "y" | undefined
  ) {
    const style = getComputedStyle(source)
    this.layer.className = "pk-drag-layer"
    this.layer.setAttribute("aria-hidden", "true")
    const { box } = this
    box.className = "pk-drag-picture"
    box.inert = true
    Object.assign(box.style, {
      // Without corners of its own it has those of the place it leaves (style-penguin.css).
      borderRadius: style.borderRadius === "0px" ? "" : style.borderRadius,
      font: style.font,
      letterSpacing: style.letterSpacing,
      color: style.color,
    })
    box.append(source.cloneNode(true))
    for (const name of ["id", "data-testid"]) box.querySelectorAll(`[${name}]`).forEach((el) => el.removeAttribute(name))
    this.layer.append(box)
  }

  /** Where the thing is now, and the point it is held by. */
  hold(held: { x: number; y: number }) {
    const home = restRect(this.source)
    this.home = home
    this.held = held
    Object.assign(this.box.style, {
      width: `${home.width}px`,
      height: `${home.height}px`,
      transformOrigin: `${held.x - home.x}px ${held.y - home.y}px`,
    })
    this.follow(held.x, held.y)
  }

  show() {
    document.body.append(this.layer)
  }

  follow(x: number, y: number) {
    this.at = {
      x: this.home.x + (this.axis === "y" ? 0 : x - this.held.x),
      y: this.home.y + y - this.held.y,
    }
    this.box.style.translate = `${this.at.x}px ${this.at.y}px`
  }

  /**
   * Lets go: the picture glides to a place, or into what stands there, and is taken away as it
   * arrives. Called again on its way it turns to the new place.
   */
  settle(place: DOMRect, into: boolean, done: () => void) {
    const { box, home, held, at, run } = this
    const { x, y, width, height } = place
    // Into something it shrinks round the point it is held by, to that thing's middle.
    const to = into ? { x: x + width / 2 - (held.x - home.x), y: y + height / 2 - (held.y - home.y) } : { x, y }
    if (run && Math.abs(to.x - this.goal.x) < 1 && Math.abs(to.y - this.goal.y) < 1) return
    this.goal = to
    this.arrive = () => {
      this.arrive = () => {}
      this.run?.cancel()
      this.layer.remove()
      done()
    }
    const timing = timingOf(box, into ? "effects-default" : "spatial-default")
    if (!width || !height || !timing.duration || prefersReducedMotion(box) || !box.animate) return this.arrive()
    const from = getComputedStyle(box)
    const start = run ? from.translate : `${at.x}px ${at.y}px`
    const frames = {
      translate: [start, `${to.x}px ${to.y}px`],
      scale: [from.scale, into ? "0.3" : "1"],
      ...(into && { opacity: [from.opacity, "0"] }),
    }
    // It no longer covers the page: the next press is the page's. Written once all is read.
    this.layer.dataset.settling = ""
    this.run = box.animate(frames, { ...timing, fill: "forwards" })
    run?.cancel()
    this.run.onfinish = this.arrive
  }

  /** Ends a glide that is still running. */
  arrive = () => {}
}

/** The one press an area follows, and the drag it becomes. */
class Drag<T> {
  private source: DragSource<T> | null = null
  /** The copy made at the press, before anything is lifted. */
  private copy: Picture | null = null
  private picture: Picture | null = null
  /** What `onMove` was told last. */
  private last: DragOver<T> | null = null
  private settling: Picture | null = null
  private lifted = false
  private start = { x: 0, y: 0 }
  private at = { x: 0, y: 0 }
  private pointer = -1
  private mouse = true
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
    this.store?.()
    this.settling?.arrive()
    const source = options.sourceAt(target)
    if (!source) return
    this.source = source
    this.pointer = event.pointerId
    this.mouse = pointerType === "mouse"
    this.start = this.at = { x: event.clientX, y: event.clientY }
    if (touch) this.hold = setTimeout(this.lift, HOLD)
    else this.copy = this.copyOf(source)
    const hear = new AbortController()
    let over = false
    const on = (type: string, listener: (event: never) => void) =>
      window.addEventListener(type, (event) => over || listener(event as never), { capture: true, signal: hear.signal })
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
    // It hears nothing more from now on; taking the listeners away can wait for the next frame.
    this.stop = () => {
      over = true
      setTimeout(() => hear.abort(), 50)
    }
  }

  private copyOf = ({ picture, element }: DragSource<T>) => new Picture(picture ?? element, this.options().axis)

  private lift = () => {
    clearTimeout(this.hold)
    const source = this.source!
    const over = this.over()
    this.picture = this.copy ?? this.copyOf(source)
    this.picture.hold(this.start)
    this.picture.layer.addEventListener("wheel", this.wheel, { passive: true })
    this.lifted = true
    this.options().onStart?.(over)
    this.move(over)
    // Called off by what heard the move.
    if (!this.lifted) return
    // On the page only now: whatever is asked of the page after it lays the picture out first.
    this.picture!.show()
    placed(source).dataset.lifted = ""
    // Text the press began to select on its way.
    getSelection()?.removeAllRanges()
  }

  /** Reads first and writes then, so the page is laid out once a frame. */
  private move(over = this.over()) {
    this.last = over
    this.scroll(over.target)
    this.options().onMove?.(over)
    this.picture?.follow(this.at.x, this.at.y)
  }

  private wheel = (event: WheelEvent) => {
    const { target } = this.over()
    scrollerOf(target, "x")?.scrollBy(event.deltaX, 0)
    scrollerOf(target, "y")?.scrollBy(0, event.deltaY)
    this.move()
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
      if (!step || (axis === "y" && this.options().scrolls?.(r, step) === false)) continue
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

  /** Tells a drop that is not told yet. */
  private store: ((leaving?: boolean) => void) | null = null

  private drop() {
    // Let go where it was held, it is over what the last move found: the page is not asked again.
    const { last, at } = this
    const over = last?.x === at.x && last.y === at.y ? last : this.over()
    const picture = this.picture!
    const into = this.options().goesInto?.(over)
    this.end()
    this.swallowClick(true)
    const hear = new AbortController()
    const arrived = () => {
      this.store?.()
      if (this.settling === picture) this.settling = null
      delete placed(over).dataset.lifted
    }
    this.store = (leaving) => {
      this.store = null
      hear.abort()
      let settle: DragSettle | (() => DragSettle)
      const tell = () => {
        settle = this.options().onDrop?.(over)
      }
      try {
        if (leaving) tell()
        else flushSync(tell)
      } finally {
        this.options().onEnd?.(over, true)
      }
      // Asked a frame later, once the page is laid out by itself.
      requestAnimationFrame(() => {
        if (this.settling !== picture) return
        const to = (typeof settle === "function" ? (settle as () => DragSettle)() : settle) ?? over.picture ?? over.element
        const goal = "into" in to ? to.into : to
        const row = over.element.contains(goal) ? over.element : goal
        if (goal.isConnected) picture.settle(restRect(goal, row), goal !== to, arrived)
      })
    }
    this.settling = picture
    picture.settle(into ? restRect(into) : placeOf(over), !!into, arrived)
    // Where nothing glides it has arrived already.
    if (!this.store) return
    // This frame is the picture's, the next one the page's. A window out of sight draws none.
    const store = () => this.store?.()
    requestAnimationFrame(() => requestAnimationFrame(store))
    setTimeout(store, 100)
    for (const type of ["pointerdown", "keydown", "pagehide"])
      window.addEventListener(type, store, { capture: true, signal: hear.signal })
  }

  /** The area leaves the page: what was let go of is told all the same. */
  leave = () => {
    this.cancel()
    this.store?.(true)
  }

  /** The press or the drag ends with nothing dropped; the picture goes home. */
  cancel = () => this.callOff(false)

  /** `released`: the button or the finger is up already, and no release follows. */
  private callOff(released: boolean) {
    const { source, picture } = this
    this.end()
    if (!source || !picture) return
    this.swallowClick(released)
    this.options().onEnd?.(source, false)
    this.settling = picture
    picture.settle(restRect(source.picture ?? source.element, source.element), false, () => {
      if (this.settling === picture) this.settling = null
      delete placed(source).dataset.lifted
    })
  }

  /**
   * The click the browser makes of the release is no click on what lies there, however late the
   * release is. Any later one is meant, also one that no press or key goes before: a screen reader's.
   */
  private swallowClick(released: boolean) {
    const hear = new AbortController()
    const quiet = { capture: true, signal: hear.signal }
    const release = () => setTimeout(() => hear.abort(), this.mouse ? 0 : TAP)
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
    this.copy = null
    this.picture = null
    this.last = null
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
  React.useEffect(() => drag.leave, [drag])
  return React.useMemo(
    () => ({ props: { onPointerDown: drag.down }, areaRef: drag.area, cancel: drag.cancel }),
    [drag]
  )
}
