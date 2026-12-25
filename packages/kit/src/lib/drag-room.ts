import { prefersReducedMotion } from "./presence"
import { restRect } from "./drag"

interface Place {
  x: number
  y: number
  width: number
  height: number
}

/** What of a list lies under a point: the item, its place in the order shown, and where on it. */
export interface RoomSpot {
  element: HTMLElement
  index: number
  /** The point across the item: 0 at its left or top edge, 1 at the other. */
  across: number
  down: number
}

/**
 * The room a sorted list or grid makes for the item being dragged over it: the others move over with
 * a transform, so nothing is laid out and nothing renders until the drop. The item's own empty place
 * goes with them, to where a drop would put it.
 *
 * It measures once, as the drag starts. One column or one row may hold items of any size; a grid's
 * cells are all of one size.
 */
export class DragRoom {
  private readonly places: Place[]
  private readonly items: HTMLElement[]
  /** The items as they are shown now, the dragged one at the room. */
  private shown: HTMLElement[]
  private spots: Place[]

  constructor(
    private readonly list: HTMLElement,
    items: Iterable<HTMLElement>,
    readonly dragged: HTMLElement
  ) {
    this.items = [...items]
    this.shown = this.items
    const from = list.getBoundingClientRect()
    this.places = this.items.map((item) => {
      const { x, y, width, height } = restRect(item)
      return { x: x - from.x, y: y - from.y, width, height }
    })
    this.spots = this.places
  }

  /** Where the dragged item's place is now. */
  get index() {
    return this.shown.indexOf(this.dragged)
  }
  /** Where the first item starts and the last one ends, in the window. */
  get ends() {
    const { y } = this.list.getBoundingClientRect()
    const last = this.spots.at(-1)!
    return { top: y + this.spots[0]!.y, bottom: y + last.y + last.height }
  }
  get home() {
    return this.items.indexOf(this.dragged)
  }
  get length() {
    return this.items.length
  }

  /** The item shown at a point of the window, the half gap round it included. */
  at(x: number, y: number): RoomSpot | null {
    const from = this.list.getBoundingClientRect()
    const [px, py] = [x - from.x, y - from.y]
    const { gapX, gapY } = this.gaps
    const index = this.spots.findIndex(
      (p) => px >= p.x - gapX && px <= p.x + p.width + gapX && py >= p.y - gapY && py <= p.y + p.height + gapY
    )
    if (index < 0) return null
    const p = this.spots[index]!
    return { element: this.shown[index]!, index, across: (px - p.x) / p.width, down: (py - p.y) / p.height }
  }

  /** Where a drop at a point would put the item in one column: under each it has passed the middle of. */
  below(x: number, y: number): number {
    const from = this.list.getBoundingClientRect()
    if (x < from.x || x > from.right) return this.home
    const passed = this.spots.filter(
      (p, i) => this.shown[i] !== this.dragged && p.y + p.height / 2 < y - from.y
    )
    return passed.length
  }

  /** Makes the room at `index` of the order. */
  open(index: number) {
    if (index === this.index) return
    const next = this.items.filter((item) => item !== this.dragged)
    next.splice(index, 0, this.dragged)
    this.shown = next
    this.spots = this.layout(next)
    const still = prefersReducedMotion(this.list)
    next.forEach((item, i) => {
      const was = this.places[this.items.indexOf(item)]!
      const { x, y } = this.spots[i]!
      item.style.transition = still ? "none" : "translate var(--duration-spring-spatial-default) var(--ease-spring-spatial-default)"
      item.style.translate = x === was.x && y === was.y ? "0px" : `${x - was.x}px ${y - was.y}px`
    })
  }

  /** Every item back in its own place: gliding, or at once when the list itself took the new order. */
  close(glide = true) {
    this.shown = this.items
    this.spots = this.places
    const moved = this.items.filter((item) => item.style.translate)
    for (const { style } of moved) {
      if (glide) style.translate = "0px"
      else Object.assign(style, { transition: "none", translate: "" })
    }
    // Once they are drawn there; a later drag may have moved one on by then.
    const clean = () => {
      for (const { style } of moved) if (!style.translate || style.translate === "0px") style.transition = style.translate = ""
    }
    setTimeout(clean, glide ? 1000 : 100)
  }

  private get gaps() {
    const [a, b] = this.places
    if (!a || !b) return { gapX: 0, gapY: 0 }
    const beside = Math.max(0, b.x - a.x - a.width) / 2
    const below = this.places.find((p) => p.y >= a.y + a.height)
    return { gapX: beside, gapY: below ? (below.y - a.y - a.height) / 2 : 0 }
  }

  /** Where the items stand in the order `next`. */
  private layout(next: HTMLElement[]): Place[] {
    const [first, second] = this.places
    if (!first || !second) return this.places
    const column = this.places.every((p) => p.x === first.x)
    const row = !column && this.places.every((p) => p.y === first.y)
    if (!column && !row) return this.places
    const [side, size] = column ? (["y", "height"] as const) : (["x", "width"] as const)
    const gap = second[side] - first[side] - first[size]
    let at = first[side]
    return next.map((item) => {
      const place = { ...this.places[this.items.indexOf(item)]!, [side]: at }
      at += place[size] + gap
      return place
    })
  }
}
