// @vitest-environment jsdom
// ConfirmDialog: the question, its answers, and a step that is running keeps it open.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ConfirmDialog } from "../src/components/confirm-dialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const onClose = vi.fn()
const onConfirm = vi.fn()
const keepBoth = vi.fn()

const dialog = () => document.querySelector<HTMLElement>("[role=alertdialog]")!
const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>("button")]
const show = (props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) =>
  act(async () =>
    root.render(
      <ConfirmDialog open title="Delete it?" description="Its files go too." confirmLabel="Delete" onClose={onClose} onConfirm={onConfirm} {...props} />
    )
  )

beforeEach(() => {
  vi.clearAllMocks()
  const host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

it("asks, runs its step and does not close itself", async () => {
  await show()
  expect(dialog().textContent).toContain("Its files go too.")
  expect(buttons().map((button) => button.textContent)).toEqual(["Cancel", "Delete"])
  await act(async () => buttons()[1].click())
  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => buttons()[0].click())
  expect(onClose).toHaveBeenCalledTimes(1)
})

it("stays while its step runs, with the focus on the button that was pressed", async () => {
  await show()
  await act(async () => buttons()[1].focus())
  await act(async () => buttons()[1].click())
  await show({ busy: true })
  expect(document.activeElement).toBe(buttons()[1])
  expect(buttons().map((button) => button.getAttribute("aria-disabled"))).toEqual(["true", "true"])
  onConfirm.mockClear()
  await act(async () => buttons().forEach((button) => button.click()))
  expect(onConfirm).not.toHaveBeenCalled()
  await act(async () => dialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
  expect(onClose).not.toHaveBeenCalled()
})

it("offers a third answer between the two, and what the answer depends on", async () => {
  await show({ secondaryAction: { label: "Keep both", onClick: keepBoth }, confirmDisabled: true, children: <p>3 files</p> })
  expect(buttons().map((button) => button.textContent)).toEqual(["Cancel", "Keep both", "Delete"])
  expect(buttons()[2].disabled).toBe(true)
  expect(dialog().textContent).toContain("3 files")
  await act(async () => buttons()[1].click())
  expect(keepBoth).toHaveBeenCalledTimes(1)
})
