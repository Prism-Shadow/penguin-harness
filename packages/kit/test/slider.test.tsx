// @vitest-environment jsdom
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it } from "vitest"

import { Slider } from "../src/components/slider"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
beforeEach(() => {
  document.body.innerHTML = `<div id="app"></div>`
  root = createRoot(document.getElementById("app")!)
})
afterEach(async () => {
  await React.act(async () => root.unmount())
})
const names = async (slider: React.ReactElement) => {
  await React.act(async () => root.render(slider))
  return [...document.querySelectorAll('input[type="range"]')].map((el) => el.getAttribute("aria-label"))
}

it("has one thumb for each value, and one for a plain number", async () => {
  expect(await names(<Slider key="1" aria-label="Zoom" value={2} />)).toEqual(["Zoom"])
  expect(await names(<Slider key="2" aria-label="Zoom" defaultValue={2} />)).toEqual(["Zoom"])
  expect(await names(<Slider key="3" aria-label="Zoom" />)).toEqual(["Zoom"])
  expect(await names(<Slider key="4" aria-label="Zoom" value={[2]} />)).toEqual(["Zoom"])
  expect(await names(<Slider key="5" aria-label="Zoom" value={[2, 5]} />)).toEqual(["Zoom (1/2)", "Zoom (2/2)"])
})
