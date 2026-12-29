// @vitest-environment jsdom
// The parts the chat's screens drew by hand before: a tab's action, a picture's
// upload, an item that is never checked, a row whose only line is its description.
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  Dock,
  DockHeader,
  DockTab,
  DockTabAction,
  DockTabList,
  PromptInputCover,
} from "../src"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const draw = (node: ReactNode) => act(() => root.render(node))
const get = (selector: string) => host.querySelector<HTMLElement>(selector)!

it("a tab's action is pressed without selecting its tab, and stands before the close button", () => {
  const mute = vi.fn()
  const pick = vi.fn()
  draw(
    <Dock value="a" onValueChange={pick}>
      <DockHeader>
        <DockTabList>
          <DockTab value="a">Files</DockTab>
          <DockTab value="b" onClose={() => {}} action={<DockTabAction label="Mute" onClick={mute} />}>
            Preview
          </DockTab>
        </DockTabList>
      </DockHeader>
    </Dock>
  )
  const action = get("[data-slot=dock-tab-action]")
  act(() => { action.click() })
  expect(mute).toHaveBeenCalledOnce()
  expect(pick).not.toHaveBeenCalled()
  expect(action.title).toBe("Mute")
  expect(action.nextElementSibling?.getAttribute("data-slot")).toBe("dock-tab-close")
  expect(action.closest("[role=tab]")).toBeNull()
})

it("a cover over the composer keeps what was typed and goes when there is none", () => {
  const box = (cover: ReactNode) => (
    <PromptInputCover data-slot="composer" cover={cover}>
      <textarea defaultValue="a draft" />
    </PromptInputCover>
  )
  draw(box(null))
  const text = get("textarea") as HTMLTextAreaElement
  draw(box(<p>Offline</p>))
  expect(get("[data-slot=composer]").dataset.covered).toBe("")
  expect(text.closest("[inert]")).not.toBeNull()
  expect(get("[data-slot=cover]").textContent).toBe("Offline")
  draw(box(null))
  expect(get("textarea")).toBe(text)
  expect(text.value).toBe("a draft")
  expect(text.closest("[inert]")).toBeNull()
})
