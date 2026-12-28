// @vitest-environment jsdom
/**
 * A menu opens over a toast that already stands in its corner: it is what the person asked for last.
 * jsdom draws no layers, so the test reads the two steps and, where they are equal, who comes later.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../src/components/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../src/components/select"
import { Toaster, toast } from "../src/components/toast"

let root: Root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  root = createRoot(document.body.appendChild(document.createElement("div")))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

/** The layer of the page an element stands in: the outermost step around it. */
function layer(element: Element) {
  let found: { step: number; at: Element } | undefined
  for (let at: Element | null = element; at; at = at.parentElement) {
    const step = /(?:^|\s)z-(\d+)(?:\s|$)/.exec(at.getAttribute("class") ?? "")
    if (step) found = { step: Number(step[1]), at }
  }
  if (!found) throw new Error("in no layer")
  return found
}

it.each([
  [
    "menu",
    <DropdownMenu open>
      <DropdownMenuTrigger>More</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Edit</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
    "[role=menu]",
  ],
  [
    "list",
    <Select open items={{ a: "A" }}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="a">A</SelectItem>
      </SelectContent>
    </Select>,
    "[role=listbox]",
  ],
])("a %s stands over the toasts", async (_, popup, role) => {
  await act(async () => root.render(<Toaster />))
  await act(async () => void toast("Saved"))
  await act(async () =>
    root.render(
      <>
        <Toaster />
        {popup}
      </>
    )
  )
  const over = layer(document.querySelector(role)!)
  const under = layer(document.querySelector("[data-slot=toast]")!)
  expect(over.step).toBeGreaterThanOrEqual(under.step)
  if (over.step === under.step)
    expect(under.at.compareDocumentPosition(over.at) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
