import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { DocumentFrame } from "../src/components/document-frame"

it("a web page lies on white, in the frame of a preview", () => {
  const html = renderToStaticMarkup(<DocumentFrame variant="page" title="report.html" />)
  expect(html).toMatch(/<iframe data-slot="document-frame" class="[^"]*bg-white[^"]*" title="report.html"/)
})
