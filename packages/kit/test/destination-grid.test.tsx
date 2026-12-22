// @vitest-environment jsdom
/**
 * The destination grid's hints (destination-grid.tsx): one tooltip for all its cards.
 *
 * Given a grid of cards, one with a name too long for it, one with a `hint` of its own,
 * When the pointer or the keyboard comes to a card,
 * Then a cut name shows whole, a hint shows under it, a hint that already says the name stands
 *   alone, and a card with neither shows nothing;
 * and a card that is another tooltip's trigger is left to that one, as is what opens from a card;
 * and a grid outside any TooltipProvider has its hints as well.
 *
 * Given cards laid out in rows,
 * When the person presses an arrow key, Home or End on one,
 * Then the focus goes to the card that way, and at an edge, or with a modifier, the key is left alone.
 *
 * Given a pointer that travels over many cards,
 * When it comes to one,
 * Then the card's fill changes at once and nothing in the card is restyled.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { act, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import {
  DestinationCard,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../src"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const LONG = "Quarterly Revenue Forecasting and Reconciliation Dashboard"
let root: Root
let host: HTMLElement

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  // jsdom lays nothing out: a name past 20 letters is the one that does not fit its two lines.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(44)
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.textContent!.length > 20 ? 88 : 44
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const card = (id: string, name: string, hint?: string, inside?: ReactNode) => (
  <DestinationItem key={id}>
    <DestinationCard id={id} hint={hint}>
      <DestinationCardTitle>{name}</DestinationCardTitle>
      {inside}
    </DestinationCard>
  </DestinationItem>
)
const show = (...cards: ReactNode[]) =>
  act(() =>
    root.render(
      <TooltipProvider delay={0} timeout={0}>
        <DestinationGrid aria-label="Apps">{cards}</DestinationGrid>
      </TooltipProvider>
    )
  )
const enter = (id: string) =>
  act(() => {
    document.getElementById(id)!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
  })
/** Presses `key` on the focused card; whether something took it. */
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
    document.activeElement!.dispatchEvent(event)
    taken = event.defaultPrevented
  })
let taken = false
const shown = () =>
  [...document.querySelectorAll('[data-slot="tooltip-content"]')].map((el) => el.textContent)

it("shows a cut name whole, a card's hint, or both, and nothing where the card says it all", () => {
  show(
    card("long", LONG),
    card("short", "Models"),
    card("hinted", "Plugins", "3 updates"),
    card("both", LONG, "Building"),
    card("named", LONG, `${LONG} is building`)
  )
  enter("long")
  expect(shown()).toEqual([LONG])
  enter("hinted")
  expect(shown()).toEqual(["3 updates"])
  enter("both")
  expect(shown()).toEqual([`${LONG}\nBuilding`])
  enter("named")
  expect(shown()).toEqual([`${LONG} is building`])
  enter("short")
  expect(document.querySelector('[data-slot="tooltip-content"]:not([data-closed])')).toBeNull()
})

it("shows its hints without a TooltipProvider around it", async () => {
  vi.useFakeTimers()
  act(() => root.render(<DestinationGrid aria-label="Apps">{card("hinted", "Plugins", "3 updates")}</DestinationGrid>))
  enter("hinted")
  act(() => void vi.advanceTimersByTime(600))
  expect(shown()).toEqual(["3 updates"])
  vi.useRealTimers()
})

it("leaves a card with a tooltip of its own, and what opens from a card, alone", () => {
  show(
    <DestinationItem key="own">
      <Tooltip>
        <TooltipTrigger
          render={
            <DestinationCard id="own">
              <DestinationCardTitle>{LONG}</DestinationCardTitle>
            </DestinationCard>
          }
        />
        <TooltipContent>⌘J</TooltipContent>
      </Tooltip>
    </DestinationItem>,
    <DestinationItem key="panel">
      {createPortal(<span id="outside">{LONG}</span>, document.body)}
    </DestinationItem>
  )
  enter("outside")
  expect(shown()).toEqual([])
  enter("own")
  expect(shown()).toEqual(["⌘J"])
})

/** Five cards in rows of three, so the second row has no third; "a" has the focus. */
function rows(dir = "ltr") {
  show(...["a", "b", "c", "d", "e"].map((id) => card(id, id)))
  host.dir = dir
  ;["a", "b", "c", "d", "e"].forEach((id, i) => {
    const column = dir === "rtl" ? 2 - (i % 3) : i % 3
    const [left, top] = [column * 100, Math.floor(i / 3) * 100]
    document.getElementById(id)!.getBoundingClientRect = () =>
      ({ left, right: left + 90, top, bottom: top + 90 }) as DOMRect
  })
  act(() => document.getElementById("a")!.focus())
}
const walked = (...keys: string[]) =>
  keys.map((key) => {
    press(key)
    return document.activeElement!.id
  })

it("walks its cards with the arrow keys, Home and End", () => {
  rows()
  expect(walked("ArrowRight", "ArrowDown", "ArrowLeft", "ArrowLeft", "ArrowUp", "End", "Home")).toEqual(
    ["b", "e", "d", "c", "c", "e", "a"]
  )
  // The third column has no card in the second row: the nearest one there.
  expect(walked("ArrowRight", "ArrowRight", "ArrowDown")).toEqual(["b", "c", "e"])
})

it("walks the way it is read in a right-to-left page", () => {
  rows("rtl")
  expect(walked("ArrowLeft", "ArrowDown", "ArrowRight")).toEqual(["b", "e", "d"])
})

it("leaves a key alone at the edge and with a modifier", () => {
  rows()
  press("ArrowUp")
  expect([document.activeElement!.id, taken]).toEqual(["a", false])
  press("ArrowRight", { metaKey: true })
  expect([document.activeElement!.id, taken]).toEqual(["a", false])
  press("ArrowRight")
  expect([document.activeElement!.id, taken]).toEqual(["b", true])
})

it("a card under the pointer changes its own fill at once, and restyles nothing in it", () => {
  const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
  const rules = [...css.matchAll(/^ {2}(.*\.pk-destination-card(?!-).*) \{\n([\s\S]*?)\n {2}\}/gm)]
  expect(rules.map(([, selector]) => selector).join()).toContain(":hover")
  for (const [, selector, body] of rules) {
    // A custom property set here is handed to every element of the icon's drawing.
    expect(body, selector).not.toMatch(/^\s*--/m)
    expect(body, selector).not.toMatch(/transition:[^;]*background/)
  }
})
