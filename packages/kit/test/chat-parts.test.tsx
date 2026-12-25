// @vitest-environment jsdom
// The parts the chat's screens drew by hand before: a tab's action, a picture's
// upload, an item that is never checked, a row whose only line is its description.
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  Attachment,
  AttachmentProgress,
  Command,
  CommandItem,
  CommandList,
  Dock,
  DockHeader,
  DockTab,
  DockTabAction,
  DockTabList,
  FileUploadOverlay,
  ItemMedia,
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

it("a dock says that it arrives only where the page asks for it", () => {
  draw(<Dock appear />)
  expect(get("[data-slot=dock]").hasAttribute("data-appear")).toBe(true)
  draw(<Dock />)
  expect(get("[data-slot=dock]").hasAttribute("data-appear")).toBe(false)
})

it("a picture's upload says its label, and shows no number before there is one", () => {
  draw(
    <Attachment>
      <AttachmentProgress label="Making it ready" />
    </Attachment>
  )
  expect(get("[role=status]").textContent).toBe("Making it ready")
  draw(
    <Attachment>
      <AttachmentProgress value={39.6} label="Uploading, 40%" />
    </Attachment>
  )
  expect(get("[role=status]").textContent).toBe("40%Uploading, 40%")
})

it("an item that is never checked has no check mark", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  Element.prototype.scrollIntoView ??= () => {}
  draw(
    <Command>
      <CommandList>
        <CommandItem indicator={false}>Fork</CommandItem>
        <CommandItem>Compact</CommandItem>
      </CommandList>
    </Command>
  )
  const items = [...host.querySelectorAll("[data-slot=command-item]")]
  expect(items.map((item) => item.querySelector("svg") !== null)).toEqual([false, true])
})

it("media can keep to the middle of a row", () => {
  draw(<ItemMedia align="center" />)
  expect(get("[data-slot=item-media]").dataset.align).toBe("center")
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

it("the drop overlay stands by itself when its owner follows the drag", () => {
  draw(<FileUploadOverlay open title="Add to the message" />)
  expect(get("[data-slot=file-upload-overlay]").textContent).toBe("Add to the message")
  draw(<FileUploadOverlay open={false} title="Add to the message" />)
  expect(host.querySelector("[data-slot=file-upload-overlay]")).toBeNull()
})
