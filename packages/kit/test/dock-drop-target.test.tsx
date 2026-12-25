import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { DockDropTarget } from "../src/components/dock"

const box = { left: 320, top: 516, width: 544, height: 344 }

describe("DockDropTarget", () => {
  it("stands on the place it is given and lets the pointer through", () => {
    const html = renderToStaticMarkup(<DockDropTarget box={box}>Move to the bottom</DockDropTarget>)
    expect(html).toContain("left:320px;top:516px;width:544px;height:344px")
    expect(html).toContain("pointer-events-none")
    expect(html).toContain("Move to the bottom")
    expect(html).not.toContain('data-over=""')
  })

  it("says that the pointer is over it", () => {
    expect(renderToStaticMarkup(<DockDropTarget box={box} over />)).toContain('data-over=""')
  })
})
