import { act } from "react"
import { vi } from "vitest"

const observers = new Set<FakeObserver>()

class FakeObserver {
  els = new Set<Element>()
  constructor(private tell: (entries: { target: Element }[]) => void) {
    observers.add(this)
  }
  observe(el: Element) {
    this.els.add(el)
    this.tell([{ target: el }])
  }
  unobserve(el: Element) {
    this.els.delete(el)
  }
  disconnect() {
    this.els.clear()
  }
  again() {
    if (this.els.size > 0) this.tell([...this.els].map((target) => ({ target })))
  }
}

/**
 * jsdom lays nothing out: here every observer hears of an element as it is watched, and of all of
 * them again with each `resize()`. The kit keeps some observers for good, so all tests share one class.
 */
export function fakeResize() {
  vi.stubGlobal("ResizeObserver", FakeObserver)
  return () => act(() => observers.forEach((observer) => observer.again()))
}
