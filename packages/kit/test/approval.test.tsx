// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationQueue,
  ConfirmationQueueNext,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationTitle,
} from "../src/components/confirmation"
import { KitProvider } from "../src/components/kit-provider"
import {
  PermissionRule,
  PermissionRuleEffect,
  PermissionRuleExample,
  PermissionRuleExamples,
  PermissionRuleList,
  PermissionRulePattern,
} from "../src/components/permission-rule"
import type { ToolState } from "../src/components/tool"

// The tool-approval pattern: decision keys and scopes on Confirmation, a queue of pending
// approvals, and the permission rules an "always" approval saves.

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  document.body.innerHTML = ""
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

function rerender(node: React.ReactNode) {
  act(() => root!.render(node))
}

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
  })
}

/** Tab, landing on an element: the browser moves the focus once the key has been heard. */
function tabTo(target: Element | null) {
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }))
    ;(target as HTMLElement).focus()
  })
}

function Approval({
  state = "approval-requested",
  onAllow,
  onDeny,
  onScope,
  children,
}: {
  state?: ToolState
  onAllow?: () => void
  onDeny?: () => void
  onScope?: (value: unknown) => void
  children?: React.ReactNode
}) {
  return (
    <Confirmation state={state}>
      <ConfirmationTitle>Run npm test?</ConfirmationTitle>
      <ConfirmationScope defaultValue="once" onValueChange={onScope}>
        <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
        <ConfirmationScopeItem value="session" description="Until you close the session">
          For this session
        </ConfirmationScopeItem>
      </ConfirmationScope>
      {children}
      <ConfirmationActions>
        <ConfirmationAction decision="deny" onClick={onDeny}>
          Deny
        </ConfirmationAction>
        <ConfirmationAction decision="allow" onClick={onAllow}>
          Allow
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}

describe("Confirmation decision keys", () => {
  it("names the group by its title and marks each decision's key where it answers", () => {
    const el = render(<Approval />)
    const group = el.querySelector('[data-slot="confirmation"]')!
    expect(group.getAttribute("role")).toBe("group")
    const title = el.querySelector('[data-slot="confirmation-title"]')!
    expect(group.getAttribute("aria-labelledby")).toBe(title.id)
    const [deny, allow] = el.querySelectorAll('[data-slot="confirmation-action"]')
    expect(deny.getAttribute("aria-keyshortcuts")).toBe("N")
    expect(allow.getAttribute("aria-keyshortcuts")).toBe("Y")
    expect(deny.className).toContain("pk-button-variant-outline")
    const key = () => allow.querySelector('[data-slot="confirmation-action-key"]')
    expect(key()).toBeNull()
    tabTo(group)
    expect(key()?.textContent).toBe("Y")
    expect(key()?.getAttribute("aria-hidden")).toBe("true")
  })

  it("Y allows and N denies while the focus is inside", () => {
    const onAllow = vi.fn()
    const onDeny = vi.fn()
    const el = render(<Approval onAllow={onAllow} onDeny={onDeny} />)
    const group = el.querySelector<HTMLElement>('[data-slot="confirmation"]')!
    tabTo(group)
    press(group, "y")
    expect(onAllow).toHaveBeenCalledTimes(1)
    press(group, "N")
    expect(onDeny).toHaveBeenCalledTimes(1)
  })

  it("ignores the keys with a modifier, on repeat, or typed into a field", () => {
    const onAllow = vi.fn()
    const el = render(
      <Approval onAllow={onAllow}>
        <input aria-label="Reason" />
      </Approval>
    )
    const group = el.querySelector('[data-slot="confirmation"]')!
    tabTo(group)
    press(group, "y", { metaKey: true })
    press(group, "y", { repeat: true })
    press(el.querySelector("input")!, "y")
    expect(onAllow).not.toHaveBeenCalled()
  })

  it("a click in the block does not turn typed letters into an answer", () => {
    const onAllow = vi.fn()
    const el = render(<Approval onAllow={onAllow} />)
    const group = el.querySelector<HTMLElement>('[data-slot="confirmation"]')!
    act(() => {
      group.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
      group.focus()
      group.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    for (const key of "yes") press(group, key)
    expect(onAllow).not.toHaveBeenCalled()
    expect(el.querySelector('[data-slot="confirmation-action-key"]')).toBeNull()
  })

  it.each([
    ["clicked in it", false],
    ["moved into it with Tab", true],
  ])("a dialog that gives the focus back leaves typed letters without an answer, though the person had %s", async (_, tabbed) => {
    const onAllow = vi.fn()
    const el = render(<Approval onAllow={onAllow} />)
    const group = el.querySelector<HTMLElement>('[data-slot="confirmation"]')!
    const dialog = document.body.appendChild(document.createElement("input"))
    if (tabbed) tabTo(group)
    else
      act(() => {
        group.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
        group.focus()
      })
    // The key's own moment is over by the time a dialog opens.
    await act(async () => void (await new Promise((done) => setTimeout(done))))
    act(() => dialog.focus())
    act(() => group.focus())
    for (const key of "yes") press(group, key)
    expect(onAllow).not.toHaveBeenCalled()
    expect(el.querySelector('[data-slot="confirmation-action-key"]')).toBeNull()
  })

  it("answers no letter while the app says the keys are not this one's", () => {
    const onAllow = vi.fn()
    const Asking = ({ live }: { live: boolean }) => (
      <Confirmation shortcutsLive={live}>
        <ConfirmationAction decision="allow" onClick={onAllow}>
          Allow
        </ConfirmationAction>
      </Confirmation>
    )
    const el = render(<Asking live={false} />)
    const group = el.querySelector('[data-slot="confirmation"]')!
    tabTo(group)
    press(group, "y")
    expect(onAllow).not.toHaveBeenCalled()
    rerender(<Asking live />)
    press(group, "y")
    expect(onAllow).toHaveBeenCalledTimes(1)
  })

  it("shows the app's own keys in the button's tooltip, and marks them where they do not answer", () => {
    const Asking = ({ live }: { live: boolean }) => (
      <Confirmation shortcutsLive={live}>
        <ConfirmationActions>
          <ConfirmationAction decision="allow" shortcut={["Alt", "Y"]}>
            Allow
          </ConfirmationAction>
        </ConfirmationActions>
      </Confirmation>
    )
    const el = render(<Asking live />)
    const button = el.querySelector<HTMLElement>('[data-slot="confirmation-action"]')!
    expect(button.textContent).toBe("Allow")
    act(() => button.focus())
    const key = () => document.querySelector('[data-slot="confirmation-action-key"]')!
    expect([...key().children].map((one) => one.textContent)).toEqual(["Alt", "Y"])
    expect(key().hasAttribute("data-idle")).toBe(false)
    rerender(<Asking live={false} />)
    expect([...key().children].map((one) => one.textContent)).toEqual(["Alt", "Y"])
    expect(key().hasAttribute("data-idle")).toBe(true)
  })

  it("does nothing once decided", () => {
    const onAllow = vi.fn()
    const el = render(<Approval state="output-available" onAllow={onAllow} />)
    press(el.querySelector('[data-slot="confirmation"]')!, "y")
    expect(onAllow).not.toHaveBeenCalled()
  })
})

describe("Focus after a decision", () => {
  const Page = ({ state }: { state?: ToolState }) => (
    <>
      <textarea aria-label="Message" />
      {state && <Approval state={state} />}
    </>
  )

  it.each([
    ["the outcome takes the buttons' place", "output-available" as const],
    ["the block is taken away", undefined],
  ])("goes back to where it was when %s", (_, after) => {
    const el = render(<Page state="approval-requested" />)
    const box = el.querySelector("textarea")!
    act(() => box.focus())
    act(() => el.querySelector<HTMLElement>('[data-decision="allow"]')!.focus())
    rerender(<Page state={after} />)
    expect(document.activeElement).toBe(box)
  })

  it("a key still held after it decided does nothing there, and the next press does", () => {
    const el = render(<Page state="approval-requested" />)
    const box = el.querySelector("textarea")!
    const heard = vi.fn()
    box.addEventListener("keydown", heard)
    act(() => box.focus())
    act(() => el.querySelector<HTMLElement>('[data-decision="allow"]')!.focus())
    rerender(<Page />)
    press(box, "Enter", { repeat: true })
    press(box, "Enter", { repeat: true })
    expect(heard).not.toHaveBeenCalled()
    act(() => void box.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true })))
    press(box, "Enter")
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("stays where the person has gone on to", () => {
    const el = render(<Page state="approval-requested" />)
    const elsewhere = document.createElement("button")
    document.body.append(elsewhere)
    act(() => el.querySelector<HTMLElement>('[data-decision="allow"]')!.focus())
    act(() => elsewhere.focus())
    rerender(<Page />)
    expect(document.activeElement).toBe(elsewhere)
  })
})

describe("ConfirmationScope", () => {
  it("is a named radio group, and digits pick an item", () => {
    const onScope = vi.fn()
    const el = render(<Approval onScope={onScope} />)
    const scope = el.querySelector('[data-slot="confirmation-scope"]')!
    expect(scope.getAttribute("role")).toBe("radiogroup")
    expect(scope.getAttribute("aria-label")).toBe("Allow for")
    const radios = el.querySelectorAll('[role="radio"]')
    expect(radios).toHaveLength(2)
    expect(radios[1].getAttribute("aria-describedby")).toBeTruthy()
    const group = el.querySelector<HTMLElement>('[data-slot="confirmation"]')!
    tabTo(group)
    press(group, "2")
    expect(onScope).toHaveBeenCalledWith("session", expect.anything())
  })

  it("is hidden once the call is decided", () => {
    const el = render(<Approval state="output-denied" />)
    expect(el.querySelector('[data-slot="confirmation-scope"]')).toBeNull()
  })

  it("takes its name from the kit's strings", () => {
    const el = render(
      <KitProvider locale="zh">
        <Approval />
      </KitProvider>
    )
    expect(el.querySelector('[data-slot="confirmation-scope"]')!.getAttribute("aria-label")).toBe("允许范围")
  })
})

describe("ConfirmationQueue", () => {
  function Queue({ states }: { states: ToolState[] }) {
    return (
      <ConfirmationQueue>
        <button type="button">Start</button>
        {states.map((state, i) => (
          <Confirmation key={i} state={state} data-testid={`c${i}`}>
            <ConfirmationTitle>Call {i}</ConfirmationTitle>
          </Confirmation>
        ))}
        <ConfirmationQueueNext />
      </ConfirmationQueue>
    )
  }

  it("J and K move between the confirmations still waiting", () => {
    const el = render(<Queue states={["approval-requested", "output-available", "approval-requested"]} />)
    const start = el.querySelector("button")!
    act(() => start.focus())
    press(start, "j")
    expect(document.activeElement).toBe(el.querySelector('[data-testid="c0"]'))
    press(document.activeElement!, "j")
    expect(document.activeElement).toBe(el.querySelector('[data-testid="c2"]'))
    press(document.activeElement!, "j")
    expect(document.activeElement).toBe(el.querySelector('[data-testid="c0"]'))
    press(document.activeElement!, "k")
    expect(document.activeElement).toBe(el.querySelector('[data-testid="c2"]'))
  })

  it("the next button counts what waits, and goes once none does", async () => {
    const el = render(<Queue states={["approval-requested", "approval-requested"]} />)
    const next = () => el.querySelector('[data-slot="confirmation-queue-next"]')
    expect(next()?.textContent).toContain("2 waiting for approval")
    expect(next()?.getAttribute("aria-keyshortcuts")).toBe("J")
    rerender(<Queue states={["approval-requested", "output-available"]} />)
    await act(async () => {})
    expect(next()?.textContent).toContain("1 waiting for approval")
    rerender(<Queue states={["output-denied", "output-available"]} />)
    await act(async () => {})
    expect(next()).toBeNull()
  })
})

describe("PermissionRule", () => {
  it("words the effect and says whether each example matches", () => {
    const el = render(
      <PermissionRuleList>
        <PermissionRule effect="deny">
          <PermissionRuleEffect />
          <PermissionRulePattern>Bash(git push *)</PermissionRulePattern>
          <PermissionRuleExamples>
            <PermissionRuleExample matched>git push origin main</PermissionRuleExample>
            <PermissionRuleExample>git pull</PermissionRuleExample>
          </PermissionRuleExamples>
        </PermissionRule>
      </PermissionRuleList>
    )
    expect(el.querySelector("li")!.getAttribute("data-effect")).toBe("deny")
    expect(el.querySelector('[data-slot="permission-rule-effect"]')!.textContent).toBe("Deny")
    const examples = el.querySelectorAll('[data-slot="permission-rule-example"]')
    expect(examples[0].textContent).toBe("Matches: git push origin main")
    expect(examples[1].textContent).toBe("Doesn’t match: git pull")
  })
})
