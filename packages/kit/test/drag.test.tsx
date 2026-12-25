// @vitest-environment jsdom
/**
 * Dragging (lib/drag.ts, lib/drag-room.ts).
 *
 * Given an area of things to drag,
 * When a mouse presses one and moves a few pixels,
 * Then a picture of it alone follows the pointer, its place is marked, and what lies under the
 *   pointer is told; letting go tells the drop, takes the picture away and swallows the click;
 * and a press that stays put is a click and nothing else;
 * and Escape, a lost pointer and a window that loses the focus end it with nothing dropped;
 * and the release's own frame starts the picture's glide alone: the drop is told a frame later, or
 *   before whatever comes first (a key, the next press, the page's or the area's end);
 * and a finger lifts by holding still, only where `touch` is set, and one that moves first does not.
 *
 * Given a list or a grid,
 * When room is made at another place,
 * Then the others stand where a drop would put them, and closing it puts them back.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { DragRoom, useDrag, type DragOptions } from "../src"
import { edgeScrollStep, restRect } from "../src/lib/drag"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root
let host: HTMLElement
const heard = { start: vi.fn(), move: vi.fn(), drop: vi.fn(), end: vi.fn(), click: vi.fn() }

function Area(options: Partial<DragOptions<string>>) {
  const { props, areaRef } = useDrag<string>({
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>("[data-thing]")
      return element && { element, item: element.dataset.thing! }
    },
    onStart: ({ item }) => heard.start(item),
    onMove: ({ x, y, target }) => heard.move(x, y, target?.id),
    onDrop: ({ item, target }) => heard.drop(item, target?.id),
    onEnd: ({ item }, dropped) => heard.end(item, dropped),
    ...options,
  })
  return (
    <div {...props} ref={areaRef} onClick={heard.click}>
      <button id="a" data-thing="a">
        A <i id="inner">icon</i>
      </button>
      <button id="b" data-thing="b">
        B
      </button>
      <input id="field" data-thing="c" />
    </div>
  )
}

const picture = () => document.querySelector<HTMLElement>(".pk-drag-picture")
const el = (id: string) => host.querySelector<HTMLElement>(`#${id}`)!
const fire = (on: EventTarget, type: string, x: number, y: number, more: PointerEventInit = {}) =>
  act(() => {
    on.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "mouse", buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, ...more })
    )
  })
const lift = () => {
  fire(el("a"), "pointerdown", 10, 10)
  fire(window, "pointermove", 30, 14)
}

const reduced = { matches: true, addEventListener() {}, removeEventListener() {} }

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has no media queries: every one answers yes, so nothing glides unless a test says so.
  document.documentElement.style.setProperty("--duration-spring-spatial-default", "300ms")
  window.matchMedia ??= () => reduced as unknown as MediaQueryList
})
beforeEach(() => {
  document.elementsFromPoint = () => [el("b"), host]
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<Area />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  for (const mock of Object.values(heard)) mock.mockClear()
})

describe("useDrag", () => {
  it("lifts a picture of the thing alone, tells what is under it, and drops", () => {
    lift()
    expect(heard.start).toHaveBeenCalledExactlyOnceWith("a")
    expect(picture()!.textContent).toBe("A icon")
    // A copy: no second element of the same name on the page.
    expect(document.querySelectorAll("#a, #inner")).toHaveLength(2)
    expect(picture()!.style.translate).toBe("20px 4px")
    expect(el("a").dataset.lifted).toBe("")
    fire(window, "pointermove", 50, 60)
    expect(heard.move).toHaveBeenLastCalledWith(50, 60, "b")
    expect(picture()!.style.translate).toBe("40px 50px")
    fire(window, "pointerup", 50, 60)
    expect(heard.drop).toHaveBeenCalledExactlyOnceWith("a", "b")
    expect(heard.end).toHaveBeenCalledExactlyOnceWith("a", true)
    expect(picture()).toBeNull()
    expect(el("a").dataset.lifted).toBeUndefined()
    act(() => el("b").click())
    expect(heard.click).not.toHaveBeenCalled()
    act(() => el("b").click())
    expect(heard.click).toHaveBeenCalledOnce()
  })

  it("drops also when the drop takes the area off the page", () => {
    act(() => root.render(<Area onDrop={({ item }) => (heard.drop(item), root.render(null))} />))
    lift()
    fire(window, "pointerup", 50, 60)
    expect(host.childElementCount).toBe(0)
    expect(heard.drop).toHaveBeenCalledOnce()
    expect(heard.end).toHaveBeenCalledExactlyOnceWith("a", true)
    expect(picture()).toBeNull()
  })

  it("leaves a press that stays put a click", () => {
    fire(el("a"), "pointerdown", 10, 10)
    fire(window, "pointermove", 14, 12)
    fire(window, "pointerup", 14, 12)
    act(() => el("a").click())
    expect(picture()).toBeNull()
    expect(heard.start).not.toHaveBeenCalled()
    expect(heard.click).toHaveBeenCalledOnce()
  })

  it.each([
    ["Escape", () => act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))],
    ["a lost pointer", () => fire(window, "pointercancel", 0, 0)],
    ["a window that loses the focus", () => act(() => void window.dispatchEvent(new Event("blur")))],
  ])("%s ends it with nothing dropped", (_, end) => {
    lift()
    end()
    expect(heard.drop).not.toHaveBeenCalled()
    expect(heard.end).toHaveBeenCalledExactlyOnceWith("a", false)
    expect(picture()).toBeNull()
    expect(el("a").dataset.lifted).toBeUndefined()
  })

  it("shows nothing of a drag called off as it lifts", () => {
    let cancel = () => {}
    const Off = () => {
      const drag = useDrag<string>({
        sourceAt: (target) => {
          const element = target.closest<HTMLElement>("[data-thing]")
          return element && { element, item: element.id }
        },
        onMove: () => cancel(),
      })
      cancel = drag.cancel
      return (
        <div {...drag.props}>
          <div id="a" data-thing="a" />
        </div>
      )
    }
    act(() => root.render(<Off />))
    document.elementsFromPoint = () => [host]
    lift()
    expect(picture()).toBeNull()
    expect(el("a").dataset.lifted).toBeUndefined()
    fire(window, "pointerup", 30, 14)
  })

  it("swallows the click of a button let go long after Escape", () => {
    vi.useFakeTimers()
    lift()
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
    act(() => vi.advanceTimersByTime(700))
    fire(window, "pointerup", 14, 12)
    act(() => el("a").click())
    expect(heard.click).not.toHaveBeenCalled()
    act(() => el("a").click())
    expect(heard.click).toHaveBeenCalledOnce()
  })

  it("puts it back when the button was let go out of hearing, and hears the next click", () => {
    vi.useFakeTimers()
    lift()
    fire(window, "pointermove", 50, 60, { buttons: 0 })
    expect(heard.end).toHaveBeenCalledExactlyOnceWith("a", false)
    expect(picture()).toBeNull()
    act(() => vi.advanceTimersByTime(700))
    act(() => el("a").click())
    expect(heard.click).toHaveBeenCalledOnce()
  })

  it("hears a click that nothing goes before, as a screen reader's, right after a drop", () => {
    vi.useFakeTimers()
    lift()
    fire(window, "pointerup", 30, 60)
    // The release's own click never came.
    act(() => vi.advanceTimersByTime(1))
    act(() => el("a").click())
    expect(heard.click).toHaveBeenCalledOnce()
  })

  it("hears a key's click right after a drag", () => {
    lift()
    act(() => void window.dispatchEvent(new Event("blur")))
    act(() => void el("a").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    act(() => el("a").click())
    expect(heard.click).toHaveBeenCalledOnce()
  })

  describe("where the picture glides", () => {
    const glides: { finish: () => void; to: string }[] = []
    beforeEach(() => {
      glides.length = 0
      reduced.matches = false
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 40, 20))
      HTMLElement.prototype.animate = function (frames: Keyframe[] | PropertyIndexedKeyframes | null) {
        const run = { cancel() {}, onfinish: null as (() => void) | null }
        glides.push({ finish: () => run.onfinish?.(), to: (frames as { translate: string[] }).translate[1]! })
        return run as unknown as Animation
      }
      vi.useFakeTimers()
      lift()
      // The list has made room 24 px further down.
      el("a").style.translate = "0px 24px"
      el("a").getBoundingClientRect = () => new DOMRect(0, 24, 40, 20)
      fire(window, "pointerup", 30, 60)
    })
    afterEach(() => {
      reduced.matches = true
      for (const layer of document.querySelectorAll(".pk-drag-layer")) layer.remove()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
      delete (HTMLElement.prototype as Partial<HTMLElement>).animate
    })

    it("starts it at the release, to the place shown, and tells the drop a frame later", () => {
      expect(glides.map((glide) => glide.to)).toEqual(["0px 24px"])
      expect(heard.drop).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(40))
      expect(heard.drop).toHaveBeenCalledOnce()
      expect(heard.end).toHaveBeenCalledExactlyOnceWith("a", true)
      expect(el("a").dataset.lifted).toBe("")
      act(() => glides.at(-1)!.finish())
      expect(picture()).toBeNull()
      expect(el("a").dataset.lifted).toBeUndefined()
      act(() => vi.advanceTimersByTime(1000))
      expect(heard.drop).toHaveBeenCalledOnce()
    })

    it.each([
      ["a key", () => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })))],
      ["the next press", () => fire(el("b"), "pointerdown", 10, 30)],
      ["the page's end", () => act(() => void window.dispatchEvent(new Event("pagehide")))],
      ["the area's leaving", () => act(() => root.render(null))],
      ["a window that draws nothing", () => (vi.stubGlobal("requestAnimationFrame", () => 0), act(() => vi.advanceTimersByTime(120)))],
    ])("tells it at once for %s, and only once", (_, comes) => {
      comes()
      expect(heard.drop).toHaveBeenCalledOnce()
      act(() => vi.advanceTimersByTime(1000))
      expect(heard.drop).toHaveBeenCalledOnce()
      fire(window, "pointercancel", 0, 0)
    })
  })

  it("drags nothing with another button, with Control, or from a field", () => {
    fire(el("a"), "pointerdown", 10, 10, { button: 2 })
    fire(window, "pointermove", 40, 10)
    fire(el("a"), "pointerdown", 10, 10, { ctrlKey: true })
    fire(window, "pointermove", 40, 10)
    fire(el("field"), "pointerdown", 10, 10)
    fire(window, "pointermove", 40, 10)
    expect(heard.start).not.toHaveBeenCalled()
  })

  it("lifts under a finger that holds still, only where it is asked to", () => {
    vi.useFakeTimers()
    const touch = { pointerType: "touch" }
    fire(el("a"), "pointerdown", 10, 10, touch)
    act(() => vi.advanceTimersByTime(1000))
    expect(picture()).toBeNull()
    fire(window, "pointerup", 10, 10, touch)
    act(() => root.render(<Area touch />))
    fire(el("a"), "pointerdown", 10, 10, touch)
    fire(window, "pointermove", 10, 30, touch)
    act(() => vi.advanceTimersByTime(1000))
    expect(picture()).toBeNull()
    fire(el("a"), "pointerdown", 10, 10, touch)
    act(() => vi.advanceTimersByTime(400))
    expect(picture()).not.toBeNull()
    fire(window, "pointercancel", 10, 10, touch)
  })

  it("swallows the click of a finger's release, which a browser makes in a later task", () => {
    vi.useFakeTimers()
    const touch = { pointerType: "touch" }
    act(() => root.render(<Area touch />))
    fire(el("a"), "pointerdown", 10, 10, touch)
    act(() => vi.advanceTimersByTime(400))
    fire(window, "pointerup", 10, 10, touch)
    act(() => vi.advanceTimersByTime(50))
    act(() => el("a").click())
    expect(heard.click).not.toHaveBeenCalled()
  })
})

it("scrolls faster the nearer the edge, and not at all in a box too low for it", () => {
  expect(edgeScrollStep(200, 0, 400)).toBe(0)
  expect(edgeScrollStep(40, 0, 400)).toBeLessThan(0)
  expect(edgeScrollStep(2, 0, 400)).toBeLessThan(edgeScrollStep(40, 0, 400))
  expect(edgeScrollStep(398, 0, 400)).toBeGreaterThan(0)
  expect(edgeScrollStep(2, 0, 90)).toBe(0)
})

describe("DragRoom", () => {
  const listOf = (boxes: [number, number, number, number][]) => {
    const items = boxes.map(([x, y, width, height]) => {
      const item = document.createElement("li")
      item.getBoundingClientRect = () => new DOMRect(x, y, width, height)
      host.append(item)
      return item
    })
    return { items, moved: () => items.map((item) => item.style.translate) }
  }

  it("moves a grid's cards to the cells a drop would put them in", () => {
    const { items, moved } = listOf([0, 110, 220].flatMap((x) => [[x, 0, 100, 50]] as [number, number, number, number][]).concat([[0, 60, 100, 50]]))
    const room = new DragRoom(host, items, items[0]!)
    room.open(3)
    expect(moved()).toEqual(["0px 60px", "-110px 0px", "-110px 0px", "220px -60px"])
    // What is shown is what is under the pointer now.
    expect(room.at(50, 25)).toMatchObject({ element: items[1], index: 0, across: 0.5 })
    expect(room.at(50, 80)).toMatchObject({ element: items[0], index: 3 })
    room.close(false)
    expect(moved()).toEqual(["", "", "", ""])
  })

  it("moves a list's rows by the height of the one that passes them", () => {
    const { items, moved } = listOf([
      [0, 0, 100, 20],
      [0, 24, 100, 40],
      [0, 68, 100, 20],
    ])
    const room = new DragRoom(host, items, items[2]!)
    room.open(0)
    expect(moved()).toEqual(["0px 24px", "0px 24px", "0px -68px"])
  })
})

it("finds where a part of a row rests while the row itself is moved", () => {
  const [row, part] = [document.createElement("li"), document.createElement("button")]
  row.append(part)
  host.append(row)
  row.style.translate = "0px 94px"
  part.style.translate = "3px"
  part.getBoundingClientRect = () => new DOMRect(13, 134, 80, 20)
  expect(restRect(part)).toMatchObject({ x: 10, y: 134 })
  expect(restRect(part, row)).toMatchObject({ x: 10, y: 40, width: 80, height: 20 })
})
