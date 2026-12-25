// @vitest-environment jsdom
/**
 * PictureChoice and AlignmentPicker: choices drawn over the kit's radio.
 *
 * - Given options, each radio is named by its label and the note in it, never by its picture, and a
 *   press on the option chooses it.
 * - Given the button after them, it is no radio; its picture is a plus, and a spinner while busy.
 * - Given nine points, the up and down keys go a row, stop at the edge, and take the focus along;
 *   disabled, they change nothing.
 */
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { AlignmentPicker, type Alignment } from "../src/components/alignment-picker"
import {
  PictureChoice,
  PictureChoiceAdd,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
} from "../src/components/picture-choice"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
beforeEach(() => {
  document.body.innerHTML = `<div id="app"></div>`
  root = createRoot(document.getElementById("app")!)
})
afterEach(async () => {
  await React.act(async () => root.unmount())
})
const draw = (element: React.ReactElement) => React.act(async () => root.render(element))
const radios = () => [...document.querySelectorAll<HTMLElement>("[role=radio]")]

it("names an option by its words and chooses it by a press on it", async () => {
  const choose = vi.fn()
  await draw(
    <PictureChoices aria-label="Theme" value="frost" onValueChange={choose}>
      <PictureChoice value="frost">
        <PictureChoiceMedia>Aa</PictureChoiceMedia>
        <PictureChoiceLabel>
          Frost <PictureChoiceNote>Geist</PictureChoiceNote>
        </PictureChoiceLabel>
      </PictureChoice>
      <PictureChoice value="doodle">
        <PictureChoiceMedia>Aa</PictureChoiceMedia>
        <PictureChoiceLabel>Doodle</PictureChoiceLabel>
      </PictureChoice>
    </PictureChoices>
  )
  const named = radios().map((r) => document.getElementById(r.getAttribute("aria-labelledby")!)!.textContent)
  expect(named).toEqual(["Frost Geist", "Doodle"])
  expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"])
  await React.act(async () => document.querySelectorAll<HTMLElement>("[data-slot=picture-choice]")[1].click())
  expect(choose.mock.calls[0][0]).toBe("doodle")
})

it("draws the way to another one as an empty picture", async () => {
  const add = (busy: boolean) =>
    draw(
      <PictureChoiceAdd busy={busy}>
        <PictureChoiceMedia />
        Choose a picture
      </PictureChoiceAdd>
    )
  await add(false)
  const button = document.querySelector<HTMLElement>("[data-slot=picture-choice-add]")!
  expect(button.tagName).toBe("BUTTON")
  expect(button.textContent).toBe("Choose a picture")
  expect(document.querySelector(".lucide-plus")).not.toBeNull()
  await add(true)
  expect(document.querySelector(".lucide-plus")).toBeNull()
  expect(document.querySelector("[data-slot=spinner]")).not.toBeNull()
})

it("moves by rows with the up and down keys", async () => {
  function Picker({ disabled = false }: { disabled?: boolean }) {
    const [at, setAt] = React.useState<Alignment>("center top")
    return <AlignmentPicker aria-label="Position" disabled={disabled} value={at} onValueChange={setAt} getLabel={(p) => p} />
  }
  const press = (key: string) =>
    React.act(async () => {
      radios()[1].dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    })
  const chosen = () => radios().find((r) => r.getAttribute("aria-checked") === "true")!.getAttribute("aria-label")
  await draw(<Picker />)
  expect(radios().length).toBe(9)
  await press("ArrowUp")
  expect(chosen()).toBe("center top")
  await press("ArrowDown")
  expect(chosen()).toBe("center center")
  expect(document.activeElement!.getAttribute("aria-label")).toBe("center center")
  await draw(<Picker disabled />)
  await press("ArrowDown")
  expect(chosen()).toBe("center center")
})
