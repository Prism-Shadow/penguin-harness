// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Markdown, MarkdownProvider, type MarkdownPipeline } from "../src/components/markdown"
import { MessageScrollerFrame } from "../src/components/message-scroller"
import { CrashBoundary } from "../src/components/crash-boundary"
import {
  startProgress,
  PROGRESS_REVEAL_MS,
  PROGRESS_DONE_STAY_MS,
  Toaster,
  toast,
} from "../src/components/toast"

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("uses the host grammar on a single source and holds link trailers until settle", () => {
  const live = vi.fn()
  const settled = vi.fn()
  const pipeline: MarkdownPipeline = {
    remarkPlugins: [],
    streamingRehypePlugins: [
      () => () => {
        live()
      },
    ],
    rehypePlugins: [
      () => () => {
        settled()
      },
    ],
  }
  const body = (streaming: boolean) => (
    <MarkdownProvider
      pipeline={pipeline}
      blockTrailer={(hrefs) => <footer>{hrefs.join(",")}</footer>}
      renderFence={(lang, code, pending) =>
        lang === "action" ? <button disabled={pending}>{code}</button> : undefined
      }
    >
      <Markdown streaming={streaming} after={<span>Tail</span>}>
        {"[Read](./notes.md)\n\n```action\nNext\n```"}
      </Markdown>
    </MarkdownProvider>
  )
  act(() => root.render(body(true)))
  expect(live).toHaveBeenCalledTimes(1)
  expect(host.querySelector("footer")).toBeNull()
  expect(host.querySelector("button")?.disabled).toBe(true)
  act(() => root.render(body(false)))
  expect(settled).toHaveBeenCalledTimes(1)
  expect(host.querySelector("footer")?.textContent).toBe("./notes.md")
  expect(host.querySelector("button")?.disabled).toBe(false)
  expect(host.querySelector("button")?.textContent).toBe("Next")
  expect(host.textContent?.endsWith("Tail")).toBe(true)
})

it("keeps the transcript viewport and its scroll offset when the host prepends messages", () => {
  const ref = React.createRef<HTMLDivElement>()
  const scroll = vi.fn()
  const body = (older: boolean) => (
    <MessageScrollerFrame ref={ref} onScroll={scroll} overlay={<button>Jump</button>}>
      {older && <div>Older</div>}
      <div>Now</div>
    </MessageScrollerFrame>
  )
  act(() => root.render(body(false)))
  const viewport = ref.current!
  viewport.scrollTop = 51
  act(() => root.render(body(true)))
  expect(ref.current).toBe(viewport)
  expect(viewport.scrollTop).toBe(51)
  expect(viewport.querySelector("button")).toBeNull()
  viewport.dispatchEvent(new Event("scroll"))
  expect(scroll).toHaveBeenCalledOnce()
})

it("reports a panel crash only on demand and recovers when its key changes", () => {
  const error = new Error("bad document")
  function Broken(): never {
    throw error
  }
  const report = { label: "Report", onOpen: vi.fn() }
  const props = { title: "Cannot display this file", reloadLabel: "Reload", report }
  vi.spyOn(console, "error").mockImplementation(() => {})
  act(() =>
    root.render(
      <CrashBoundary resetKey="a" {...props}>
        <Broken />
      </CrashBoundary>
    )
  )
  expect(report.onOpen).not.toHaveBeenCalled()
  host.querySelector<HTMLButtonElement>("[data-report-issue]")!.click()
  expect(report.onOpen).toHaveBeenCalledWith(error, expect.stringContaining("Broken"))
  act(() =>
    root.render(
      <CrashBoundary resetKey="b" {...props}>
        Ready
      </CrashBoundary>
    )
  )
  expect(host.textContent).toBe("Ready")
})

it("skips fast operations and closes a finished progress toast after its reading interval", () => {
  vi.useFakeTimers()
  const show = vi.spyOn(toast, "progress")
  const fast = startProgress({ title: "First" })
  fast.finish()
  vi.advanceTimersByTime(PROGRESS_REVEAL_MS)
  expect(fast.closed).toBe(true)
  expect(show).not.toHaveBeenCalled()
  const slow = startProgress({ title: "Second" })
  slow.update({ value: 3, max: 10 })
  vi.advanceTimersByTime(PROGRESS_REVEAL_MS)
  expect(show).toHaveBeenCalledWith("Second", expect.objectContaining({ progress: 30 }))
  slow.finish({ title: "Done" })
  vi.advanceTimersByTime(PROGRESS_DONE_STAY_MS - 1)
  expect(slow.closed).toBe(false)
  vi.advanceTimersByTime(1)
  expect(slow.closed).toBe(true)
})

it("lets the user close a live progress toast without another update reopening it", async () => {
  vi.useFakeTimers()
  act(() => root.render(<Toaster />))
  const job = startProgress({ title: "Removing files" })
  await act(async () => vi.advanceTimersByTimeAsync(PROGRESS_REVEAL_MS))
  act(() => job.update({ value: 5, max: 8 }))
  expect(document.querySelector('[data-slot="toast-progress"]')).not.toBeNull()
  act(() => document.querySelector<HTMLButtonElement>('[data-slot="toast-close"]')!.click())
  expect(job.closed).toBe(true)
  const update = vi.spyOn(toast, "update")
  act(() => job.finish({ failed: true }))
  expect(update).not.toHaveBeenCalled()
})

it("copies a fenced block on ordinary HTTP and shows success only when the fallback writes", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: undefined } }))
  const descriptor = Object.getOwnPropertyDescriptor(document, "execCommand")
  const writes: string[] = []
  const command = vi.fn((action: string) => {
    const area = document.querySelector("textarea")!
    if (action !== "copy" || !area) return false
    writes.push(area.value.slice(area.selectionStart, area.selectionEnd))
    return true
  })
  Object.defineProperty(document, "execCommand", { configurable: true, value: command })
  try {
    const code = "first line\nsecond line"
    await act(async () => root.render(<Markdown>{"~~~\n" + code + "\n~~~"}</Markdown>))
    const copy = host.querySelector<HTMLButtonElement>('[data-slot="code-block-copy-button"]')!
    command.mockReturnValueOnce(false)
    await act(async () => copy.click())
    expect(command).toHaveBeenCalledWith("copy")
    expect(copy.hasAttribute("data-copied")).toBe(false)
    await act(async () => copy.click())
    expect(writes).toEqual([code])
    expect(copy.getAttribute("data-copied")).toBe("true")
    expect(document.querySelector("textarea")).toBeNull()
    act(() => vi.advanceTimersByTime(2000))
    expect(copy.hasAttribute("data-copied")).toBe(false)
  } finally {
    if (descriptor) Object.defineProperty(document, "execCommand", descriptor)
    else Reflect.deleteProperty(document, "execCommand")
  }
})
