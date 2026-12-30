// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it } from "vitest"
import { AppShellSkipLink } from "../src/components/app-shell"

it("moves focus to the main column without touching the address", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <>
        <AppShellSkipLink target="page-main" />
        <button>sidebar</button>
        <main id="page-main" tabIndex={-1}>
          page
        </main>
      </>
    )
  )
  const before = location.hash
  act(() => host.querySelector<HTMLAnchorElement>("a")!.click())
  expect(document.activeElement?.id).toBe("page-main")
  expect(location.hash).toBe(before)
  act(() => root.unmount())
  host.remove()
})
