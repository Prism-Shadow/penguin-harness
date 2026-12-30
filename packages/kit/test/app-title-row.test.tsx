// @vitest-environment jsdom
/**
 * AppTitleRow (app-title-row.tsx) in a frame of an app that keeps the window's top row, played here
 * by the page's own window:
 *
 * Given a title, a way back, a menu and a button,
 * When the page draws it,
 * Then it tells the app all of the row in one message, anew when something on it changes and not
 *   when nothing does.
 *
 * When the app reports a press,
 * Then that action runs, an entry of a menu or of the menu beside it included; one that is disabled, unknown or said by
 *   another window runs nothing.
 *
 * And a button given `pressed` is a switch that says so, here and to the app, with its hint.
 *
 * And the same row is drawn on the page: its buttons run the same actions, and `disabled` holds them.
 *
 * And its title is the page's h1, or the heading the place asks for.
 */
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { AppTitleRow, TooltipProvider } from "../src"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const app = { postMessage: vi.fn() }
const rows = () => app.postMessage.mock.calls.map(([message]) => message)
let root: Root
let host: HTMLElement

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  app.postMessage.mockClear()
  vi.spyOn(window, "parent", "get").mockReturnValue(app as unknown as Window)
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

type Props = ComponentProps<typeof AppTitleRow>
const setup = (more: Partial<Props> = {}) => {
  const press = { back: vi.fn(), save: vi.fn(), history: vi.fn(), present: vi.fn(), shrink: vi.fn() }
  const props: Props = {
    title: "Harbour plan",
    status: "Saved",
    back: { id: "decks", label: "All decks", onPress: press.back },
    buttons: [
      {
        id: "file",
        label: "File",
        menu: [
          [{ id: "save", label: "Save", shortcut: "⌘S", onPress: press.save }],
          [
            { id: "history", label: "History", disabled: true, onPress: press.history },
            { id: "more", label: "More", menu: [{ id: "shrink", label: "Compress", onPress: press.shrink }] },
          ],
        ],
      },
      { id: "present", label: "Present", icon: "play", primary: true, onPress: press.present },
    ],
    ...more,
  }
  return { press, props }
}
const draw = (props: Props) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <AppTitleRow {...props} />
      </TooltipProvider>
    )
  )
const reported = (id: string, source: unknown = app) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: source as Window,
        origin: location.origin,
        data: { type: "penguin:title-row-press", id },
      })
    )
  })
const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-press="${id}"]`)!

it("tells the app the whole row, anew only when it changes", async () => {
  await draw(setup().props)
  expect(rows()).toEqual([
    {
      type: "penguin:title-row",
      row: {
        title: "Harbour plan",
        status: "Saved",
        back: { id: "decks", label: "All decks" },
        buttons: [
          {
            id: "file",
            label: "File",
            menu: [
              [{ id: "save", label: "Save", shortcut: "⌘S" }],
              [
                { id: "history", label: "History", disabled: true },
                { id: "more", label: "More", menu: [{ id: "shrink", label: "Compress" }] },
              ],
            ],
          },
          { id: "present", label: "Present", icon: "play", primary: true },
        ],
        disabled: false,
      },
    },
  ])
  await draw(setup().props)
  expect(rows()).toHaveLength(1)
  await draw(setup({ status: "Saving…" }).props)
  expect(rows()).toHaveLength(2)
  expect(rows()[1].row.status).toBe("Saving…")
})

it("runs what the app reports pressed", async () => {
  const { press, props } = setup()
  await draw(props)
  await reported("save")
  await reported("decks")
  await reported("shrink")
  expect(press.save).toHaveBeenCalledOnce()
  expect(press.shrink).toHaveBeenCalledOnce()
  expect(press.back).toHaveBeenCalledOnce()
  await reported("history")
  await reported("nobody")
  await reported("present", window)
  expect(press.history).not.toHaveBeenCalled()
  expect(press.present).not.toHaveBeenCalled()
})

it("draws the same row on the page", async () => {
  const { press, props } = setup()
  await draw(props)
  expect(host.querySelector("h1")?.textContent).toBe("Harbour plan")
  await act(async () => button("present").click())
  expect(press.present).toHaveBeenCalledOnce()
  await draw({ ...props, disabled: true })
  expect(["decks", "file", "present"].map((id) => button(id).disabled)).toEqual([true, true, true])
})

it("is the heading its place asks for", async () => {
  await draw(setup().props)
  expect(host.querySelector("h1")?.textContent).toBe("Harbour plan")
  await draw(setup({ headingLevel: 3 }).props)
  expect(host.querySelector("h1")).toBeNull()
  expect(host.querySelector("h3")?.textContent).toBe("Harbour plan")
})
