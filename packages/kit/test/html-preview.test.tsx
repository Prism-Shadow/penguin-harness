// @vitest-environment jsdom
// Given a page an Agent wrote, then the frame that runs it never gets the origin of the app around it,
// so its scripts can't read the app's storage or cookies.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it } from "vitest"
import { HtmlPreview, HtmlPreviewContent } from "../src/components/html-preview"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it("runs a page's scripts and nothing more", async () => {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <HtmlPreview>
        <HtmlPreviewContent title="Report">{"<h1>Report</h1>"}</HtmlPreviewContent>
      </HtmlPreview>
    )
  )
  expect(host.querySelector("iframe")!.getAttribute("sandbox")).toBe("allow-scripts")
  await act(async () => root.unmount())
  host.remove()
})
