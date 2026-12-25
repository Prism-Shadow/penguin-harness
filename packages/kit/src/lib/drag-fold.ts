import { prefersReducedMotion, timingOf } from "./presence"
import { scrollerOf } from "./drag"

/**
 * A list of headed groups while one of them is in the hand: only the headings show, so the groups
 * are a few rows apart, however much each holds. The heading in the hand stays under the pointer,
 * by scrolling and by room at the list's ends; the others glide.
 */
export class DragFold {
  private readonly list: HTMLElement
  private readonly scroller: Element | null
  private readonly scrolled: number
  private readonly bodies: HTMLElement[]

  constructor(
    private readonly group: HTMLElement,
    private readonly head: HTMLElement,
    bodyOf: (group: HTMLElement) => HTMLElement | null
  ) {
    this.list = group.parentElement!
    this.scroller = scrollerOf(group, "y")
    this.scrolled = this.scroller?.scrollTop ?? 0
    this.bodies = this.groups.flatMap((other) => bodyOf(other) ?? [])
    this.glide(() => {
      const y = this.y
      // Their layout is kept, so they come back at no cost.
      for (const { style } of this.bodies) Object.assign(style, { contentVisibility: "hidden", height: "0", overflow: "hidden" })
      this.scrollBy(this.y - y)
      const over = this.y - y
      this.list.style[over < 0 ? "paddingTop" : "paddingBottom"] = `${Math.abs(over)}px`
      if (over > 0) this.scrollBy(over)
    })
  }

  /** Everything shows again: round the heading where it stands now, or as it was before the drag. */
  end(moved: boolean) {
    this.glide(() => {
      const y = this.y
      for (const { style } of this.bodies) Object.assign(style, { contentVisibility: "", height: "", overflow: "" })
      Object.assign(this.list.style, { paddingTop: "", paddingBottom: "" })
      if (!moved && this.scroller) this.scroller.scrollTop = this.scrolled
      // Its own place: a heading that sticks to the top stands lower than that.
      else this.scrollBy(this.group.getBoundingClientRect().top - y)
    })
    // What they hold comes once the headings are nearly there, or it lies over them on their way.
    const [first] = this.bodies
    if (!first?.animate || prefersReducedMotion(first)) return
    const delay = Number(timingOf(first, "spatial-default").duration) / 2
    for (const body of this.bodies)
      body.animate({ opacity: [0, 1] }, { ...timingOf(body, "effects-default"), delay, fill: "backwards" })
  }

  private get groups() {
    return [...this.list.children] as HTMLElement[]
  }

  /** Where the heading stands. */
  private get y() {
    return this.head.getBoundingClientRect().top
  }

  private scrollBy(y: number) {
    if (this.scroller && y) this.scroller.scrollTop += y
  }

  /** Changes the list, and has its groups glide from where they stood to where they stand then. */
  private glide(change: () => void) {
    const { list, groups } = this
    const tops = groups.map((group) => group.getBoundingClientRect().top)
    change()
    if (!list.animate || prefersReducedMotion(list)) return
    // From no further than just out of view.
    const far = this.scroller?.clientHeight ?? innerHeight
    const ways = groups.map((group, i) => tops[i]! - group.getBoundingClientRect().top)
    const timing = timingOf(list, "spatial-default")
    ways.forEach((way, i) => {
      if (Math.abs(way) < 1) return
      const from = Math.max(-far, Math.min(far, way))
      // On top of the room a drag makes, which moves them too.
      groups[i]!.animate({ translate: [`0px ${from}px`, "0px 0px"] }, { ...timing, composite: "add" })
    })
  }
}
