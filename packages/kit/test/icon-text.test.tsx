// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { IconText } from "../src/components/icon-text"

const draw = (node: React.ReactNode) => {
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(node)
  return host.querySelector<HTMLElement>("[data-slot=icon-text]")!
}

it("says what a bare figure counts, after the figure", () => {
  expect(draw(<IconText icon={<svg />} label="Agents">3</IconText>).textContent).toBe("3 Agents ")
  expect(draw(<IconText icon={<svg />}>Homepage</IconText>).textContent).toBe("Homepage")
})

it("draws another element with render, its icon first", () => {
  const link = draw(
    <IconText icon={<svg />} label="Site" render={<a href="https://example.com" />}>
      Homepage
    </IconText>
  )
  expect(link.tagName).toBe("A")
  expect(link.getAttribute("href")).toBe("https://example.com")
  expect(link.firstElementChild!.tagName).toBe("svg")
})
