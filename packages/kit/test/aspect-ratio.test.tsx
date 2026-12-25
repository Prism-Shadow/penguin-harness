import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"

import { AspectRatio } from "../src/components/aspect-ratio"

it("draws a frame around the media only when it is asked to", () => {
  const plain = renderToStaticMarkup(<AspectRatio ratio={2} />)
  const framed = renderToStaticMarkup(<AspectRatio framed ratio={2} />)
  expect(plain).not.toContain("border")
  expect(plain).not.toContain("framed")
  expect(framed).toContain("rounded-lg border bg-muted")
  expect(framed).not.toContain("framed")
})
