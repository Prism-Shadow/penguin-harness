// @vitest-environment jsdom
// Forms with edits that aren't saved: what a leave finds, what it asks, what it does then.
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  guardLeave,
  hasUnsaved,
  joinUnsavedRegistry,
  UnsavedChangesPrompt,
  useFormDraft,
  useGuardedClose,
  useSaving,
  type FormDraft,
  type UnsavedRegistry,
} from "../src/components/unsaved-changes"
import { Button } from "../src/components/button"
import { discardUnsaved, sameValue } from "../src/lib/unsaved-changes"

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ""
  joinUnsavedRegistry(null)
  discardUnsaved()
})
const render = (node: React.ReactNode) => act(async () => root.render(node))
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)
const press = (name: string) => act(async () => button(name)!.click())
const asking = () => document.querySelector("[data-unsaved-prompt]") !== null
const unloadHeld = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }))

type Settings = { name: string; port?: number }
let form: FormDraft<Settings>
let close: () => void
function Form({ stored, scope, saving = false, onClose = () => {} }: { stored: Settings; scope?: string; saving?: boolean; onClose?: () => void }) {
  form = useFormDraft(stored, { ...(scope && { scope }), normalize: (v) => ({ ...v, name: v.name.trim() }) })
  useSaving(saving, form.scope)
  close = useGuardedClose(onClose, form.scope)
  return null
}
const edit = (name: string) => act(async () => form.patch({ name }))

describe("a form's draft", () => {
  it("has edits until it is typed back, saved or reset", async () => {
    await render(<Form stored={{ name: "a" }} />)
    expect(form.dirty).toBe(false)
    await edit("b")
    expect([form.dirty, hasUnsaved()]).toEqual([true, true])
    await edit(" a ")
    expect([form.dirty, hasUnsaved()]).toEqual([false, false])
    await edit("b")
    await act(async () => form.adopt({ name: "b" }))
    expect([form.dirty, form.baseline.name]).toEqual([false, "b"])
    await edit("c")
    await act(async () => form.reset())
    expect(form.draft.name).toBe("b")
  })

  it("follows a newly loaded value, unless the person has typed", async () => {
    await render(<Form stored={{ name: "a" }} />)
    await render(<Form stored={{ name: "b" }} />)
    expect(form.draft.name).toBe("b")
    await edit("mine")
    await render(<Form stored={{ name: "c" }} />)
    expect([form.draft.name, form.baseline.name, form.dirty]).toEqual(["mine", "c", true])
  })

  it("goes with its component", async () => {
    await render(<Form stored={{ name: "a" }} />)
    await edit("b")
    await render(null)
    expect(hasUnsaved()).toBe(false)
  })
})

describe("leaving", () => {
  const open = async (props: Partial<React.ComponentProps<typeof Form>> = {}) => {
    const onClose = vi.fn()
    const view = (more = {}) => (
      <>
        <Form stored={{ name: "a" }} onClose={onClose} {...props} {...more} />
        <UnsavedChangesPrompt />
      </>
    )
    await render(view())
    return { onClose, again: (more: object) => render(view(more)) }
  }

  it("asks nothing without edits, or for edits of another surface", async () => {
    const { onClose } = await open({ scope: "page" })
    await act(async () => close())
    expect(onClose).toHaveBeenCalledOnce()
    await edit("b")
    const left = vi.fn()
    await act(async () => void (await guardLeave(left, "dialog")))
    expect([left.mock.calls.length, asking()]).toEqual([1, false])
  })

  it("asks, and keeps the edits or drops them", async () => {
    const { onClose } = await open()
    await edit("b")
    await act(async () => close())
    expect(asking()).toBe(true)
    await press("Keep editing")
    expect([onClose.mock.calls.length, form.draft.name]).toEqual([0, "b"])
    await act(async () => close())
    await press("Discard changes")
    expect([onClose.mock.calls.length, form.draft.name, hasUnsaved()]).toEqual([1, "a", false])
  })

  it("keeps editing on Escape, which nothing else hears", async () => {
    const { onClose } = await open()
    await edit("b")
    await act(async () => close())
    const heard = vi.fn()
    window.addEventListener("keydown", heard)
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))
    window.removeEventListener("keydown", heard)
    expect([heard.mock.calls.length, onClose.mock.calls.length, form.draft.name]).toEqual([0, 0, "b"])
    expect(document.querySelector("[data-unsaved-prompt][data-open]")).toBeNull()
  })

  it("asks once for two leaves at the same time", async () => {
    await open()
    await edit("b")
    const [one, two] = [vi.fn(), vi.fn()]
    await act(async () => {
      void guardLeave(one)
      void guardLeave(two)
    })
    expect(document.querySelectorAll("[data-unsaved-prompt]")).toHaveLength(1)
    await press("Discard changes")
    expect([one.mock.calls.length, two.mock.calls.length]).toEqual([1, 1])
  })

  it("waits for a save that runs there", async () => {
    const { onClose, again } = await open({ saving: true })
    await edit("b")
    await act(async () => close())
    expect([asking(), onClose.mock.calls.length]).toEqual([false, 0])
    await again({ saving: false })
    await act(async () => close())
    expect(asking()).toBe(true)
  })

  it("lets go when nobody can ask", async () => {
    const onClose = vi.fn()
    await render(<Form stored={{ name: "a" }} onClose={onClose} />)
    await edit("b")
    await act(async () => close())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("has the browser ask before the page unloads, while there are edits", async () => {
    await open()
    expect(unloadHeld()).toBe(false)
    await edit("b")
    expect(unloadHeld()).toBe(true)
    await edit("a")
    expect(unloadHeld()).toBe(false)
  })
})

it("joins a registry the app has already", async () => {
  const forms = new Map<symbol, string | null>()
  const theirs: UnsavedRegistry = {
    markUnsaved: (scope) => {
      const id = Symbol()
      forms.set(id, scope)
      return id
    },
    clearUnsaved: (id) => void forms.delete(id),
    hasUnsaved: (scope) => [...forms.values()].some((s) => scope === undefined || s === scope),
    discardUnsaved: () => forms.clear(),
    markSaving: () => Symbol(),
    clearSaving: () => {},
    isSaving: () => false,
    confirmDiscard: vi.fn(async () => true),
  }
  joinUnsavedRegistry(theirs)
  const onClose = vi.fn()
  await render(<Form stored={{ name: "a" }} scope="settings" onClose={onClose} />)
  await edit("b")
  expect([...forms.values()]).toEqual(["settings"])
  await act(async () => close())
  expect(theirs.confirmDiscard).toHaveBeenCalledOnce()
  expect(onClose).toHaveBeenCalledOnce()
})

it("compares form values by what they hold", () => {
  expect(sameValue({ a: [1, { b: new Set([1, 2]) }] }, { a: [1, { b: new Set([2, 1]) }], c: undefined })).toBe(true)
  expect(sameValue({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
  expect(sameValue([1], { 0: 1 })).toBe(false)
})

it("keeps Save off without an edit, whatever else is said about it", async () => {
  await render(
    <>
      <Button unchanged disabled={false}>Save</Button>
      <Button unchanged={false} disabled>Busy</Button>
      <Button unchanged={false}>Ready</Button>
    </>
  )
  expect(["Save", "Busy", "Ready"].map((name) => button(name)!.disabled)).toEqual([true, true, false])
  expect(["Save", "Busy"].map((name) => button(name)!.hasAttribute("data-unchanged"))).toEqual([true, false])
})
