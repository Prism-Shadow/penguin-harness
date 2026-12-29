import * as React from "react"
import { sizeWatch } from "./observe-size"

type Styles = Record<string, string>
// `data-one-row` puts a close button that stands in the corner back into the row, so the row measures
// the same in either layout and the decision can't swing.
const ONE_ROW: Styles = { width: "max-content", "max-width": "none", "flex-wrap": "nowrap" }

/** Forces `styles` on each element while `read` runs. */
function withStyles<T>(els: HTMLElement[], styles: (el: HTMLElement) => Styles, oneRow: boolean, read: () => T): T {
  const saved = els.map((el) => el.getAttribute("style"))
  const forced = els.map(styles)
  els.forEach((el, i) => {
    if (oneRow) el.dataset.oneRow = ""
    for (const [name, value] of Object.entries(forced[i]!)) el.style.setProperty(name, value, "important")
  })
  const result = read()
  els.forEach((el, i) => {
    if (oneRow) delete el.dataset.oneRow
    if (saved[i] == null) el.removeAttribute("style")
    else el.setAttribute("style", saved[i]!)
  })
  return result
}

/** The width each element takes on one row, whatever its layout now. */
const oneRowWidths = (els: HTMLElement[]) =>
  withStyles(els, () => ONE_ROW, true, () => els.map((el) => el.getBoundingClientRect().width))

type Stack = { actions: HTMLElement; container: HTMLElement; title?: string; watched: HTMLElement[] }
const stacks = new Set<Stack>()

const sizes = sizeWatch((changed) => {
  const shown = [...stacks]
    .filter(({ actions, watched }) => watched.some((el) => changed.includes(el)) && actions.getClientRects().length > 0)
    .map(({ actions, container, title }) => {
      const style = getComputedStyle(container)
      const heading = title ? container.querySelector<HTMLElement>(`:scope > ${title}`) : null
      const gap = heading ? parseFloat(style.columnGap) || 0 : 0
      const icon = heading && container.querySelector(":scope > svg")
      return {
        actions,
        container,
        heading,
        room: container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        // What stands beside the title besides the actions.
        beside: gap + (icon ? icon.getBoundingClientRect().width + gap : 0),
      }
    })
  if (!shown.length) return
  const heights = new Map(shown.map(({ container }) => [container, `${container.getBoundingClientRect().height}px`]))
  // While it is measured, a container keeps its height: a notice that got shorter for the reading would
  // have the browser pull a transcript above it, scrolled to its end, up.
  const held = (el: HTMLElement) => ({ height: heights.get(el)!, "min-height": heights.get(el)!, "max-height": heights.get(el)! })
  const stacked = withStyles([...heights.keys()], held, false, () => {
    const widths = oneRowWidths(shown.map(({ actions }) => actions))
    const asked = shown.filter(({ heading, room }, i) => heading && widths[i]! <= room / 2 + 0.5)
    const titles = oneRowWidths(asked.map(({ heading }) => heading!))
    return shown.map((one, i) => {
      const at = asked.indexOf(one)
      return at < 0 ? widths[i]! > one.room / 2 + 0.5 : titles[at]! + one.beside + widths[i]! > one.room + 0.5
    })
  })
  shown.forEach(({ container }, i) => {
    const stacks = stacked[i]! && container.dataset.close !== "alone"
    if (stacks !== container.hasAttribute("data-stacked")) container.toggleAttribute("data-stacked", stacks)
  })
}, true)

// Trailing actions beside a title (AlertAction, CardAction) may take at most half their container.
// When their one-row width is more than that, the container gets `data-stacked` and its recipe moves
// them to a row of their own under the text, instead of wrapping one action alone onto a second line.
// With `title` (a selector for the title, a child of the container), they also stack when the title
// would not sit on one line beside them. No width compared depends on the current state, so the answer
// can't swing. A close button by itself (AlertAction's `data-close="alone"`) never stacks.
export function useStackWhenWide(ref: React.RefObject<HTMLElement | null>, { title }: { title?: string } = {}) {
  React.useLayoutEffect(() => {
    const actions = ref.current
    const container = actions?.parentElement
    if (!actions || !container) return
    const heading = title && container.querySelector<HTMLElement>(`:scope > ${title}`)
    const stack: Stack = { actions, container, title, watched: heading ? [container, actions, heading] : [container, actions] }
    stacks.add(stack)
    const stops = stack.watched.map(sizes.watch)
    return () => {
      stacks.delete(stack)
      for (const stop of stops) stop()
      if (![...stacks].some((other) => other.container === container)) container.removeAttribute("data-stacked")
    }
  }, [ref, title])
}
