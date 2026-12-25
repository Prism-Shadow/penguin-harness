import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { FindBar, FindBarAction, FindBarControls, FindBarExtra, FindBarInput, FindBarMatchCase, FindBarRow } from "../src/components/find-bar"

it("a find line has the controls that leave it and the menu that comes for them", () => {
  const html = renderToStaticMarkup(
    <FindBarRow>
      <FindBar query="a" index={0} count={2}>
        <FindBarInput />
        <FindBarControls>
          <FindBarMatchCase fit="row" />
          <FindBarAction fit="menu" active aria-label="Options" />
        </FindBarControls>
      </FindBar>
      <FindBarExtra icon={<svg />} aria-label="Load earlier">
        Load earlier
      </FindBarExtra>
    </FindBarRow>
  )
  expect(html).toMatch(/^<div data-slot="find-bar-row"/)
  expect(html).toMatch(/data-slot="find-bar-match-case"[^>]*aria-pressed="false"|aria-pressed="false"[^>]*data-slot="find-bar-match-case"/)
  expect(html).toContain('data-active="true"')
  expect(html).toContain('data-slot="find-bar-extra"')
})
