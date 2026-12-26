import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Hinted } from "../src/components/tooltip"

// A word is no control: without a tab stop of its own the keyboard never reaches its hint.
it("takes the focus, and a mark is a picture named by its hint", () => {
  const word = renderToStaticMarkup(<Hinted hint="Kept on the server">set</Hinted>)
  expect(word).toContain('tabindex="0"')
  expect(word).not.toContain("role=")
  const mark = renderToStaticMarkup(
    <Hinted mark hint="Waits for a key">
      <svg />
    </Hinted>
  )
  expect(mark).toContain('role="img"')
  expect(mark).toContain('aria-label="Waits for a key"')
})
