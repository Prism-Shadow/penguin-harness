// @vitest-environment jsdom
/**
 * KeepRoom: a value in the room of its widest version.
 *
 * - Given texts to keep room for, the page's own text is the shown one alone; the others only
 *   take room, hidden from assistive technology.
 * - Given an element to keep room for, it is hidden and can't be reached; an entry that isn't
 *   there draws nothing.
 * - Given another element to render as, the props and the class of the caller are on it.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { KeepRoom } from "../src/components/keep-room"

function doc(html: string) {
  const host = document.createElement("div")
  host.innerHTML = html
  return host
}

it("keeps the room of texts without putting them into the page's text", () => {
  const host = doc(renderToStaticMarkup(<KeepRoom room={["Back up all", "Back up 4 parts"]}>Back up 3 parts</KeepRoom>))
  expect(host.textContent).toBe("Back up 3 parts")
  const kept = [...host.querySelectorAll("[data-room]")]
  expect(kept.map((e) => e.getAttribute("data-room"))).toEqual(["Back up all", "Back up 4 parts"])
  for (const e of kept) expect(e.getAttribute("aria-hidden")).toBe("true")
})

it("hides an element it keeps the room of", () => {
  const host = doc(renderToStaticMarkup(<KeepRoom room={[<button key="wide">Wide</button>, false, null]}>now</KeepRoom>))
  const kept = host.querySelector("button")!.parentElement!
  expect(kept.getAttribute("aria-hidden")).toBe("true")
  expect(kept.hasAttribute("inert")).toBe(true)
  expect(kept.classList).toContain("invisible")
  expect(host.firstElementChild!.childElementCount).toBe(2)
})

it("renders as what the caller wants", () => {
  const host = doc(renderToStaticMarkup(<KeepRoom room="88" render={<div />} id="n" className="justify-items-end" />))
  const root = host.firstElementChild!
  expect(root.tagName).toBe("DIV")
  expect(root.id).toBe("n")
  expect(root.getAttribute("data-slot")).toBe("keep-room")
  expect(root.classList).toContain("grid")
  expect(root.classList).toContain("justify-items-end")
})
