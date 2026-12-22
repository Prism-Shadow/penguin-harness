import type * as React from "react"

/*
 * What lies below a box whose height is moving (DESIGN.md §Motion). Every frame of the move gives
 * all of it a new place, and the browser would visit and repaint each element in there. Held as
 * layers of their own, the blocks below move whole: the same picture for a fraction of the work.
 * Held only while the height moves, because a layer costs memory.
 */

// The nearest blocks only: past these the layers cost more than they save.
const MOST = 96
// Let go this many blocks a frame, so the end of the move is no heavier than its middle.
const SLICE = 8

const held = new Map<HTMLElement, { n: number; own: string }>()

// A layer is also the box its absolute and fixed descendants are placed in. A block with one that is
// placed in something further out would see it jump, so that block is left as it is.
function keepsItsOwn(block: HTMLElement) {
  for (const el of block.querySelectorAll<HTMLElement>(".absolute, .fixed")) {
    if (!block.contains(el.offsetParent)) return false
  }
  return true
}

// The blocks that follow `el` down the page: its next siblings and those of each ancestor, up to
// the box that scrolls or one that is out of the flow.
function blocksBelow(el: HTMLElement) {
  const blocks: HTMLElement[] = []
  const edge = el.getBoundingClientRect().bottom - 1
  for (let at: HTMLElement | null = el; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at)
    if (at !== el && /auto|scroll/.test(style.overflowY)) break
    if (/absolute|fixed/.test(style.position)) break
    for (let next = at.nextElementSibling; next; next = next.nextElementSibling) {
      if (blocks.length === MOST) return blocks
      if (next instanceof HTMLElement && next.getBoundingClientRect().top >= edge && keepsItsOwn(next)) blocks.push(next)
    }
  }
  return blocks
}

/** Holds the blocks below `el` as layers, and returns the release. Holds are counted. */
function holdBelow(el: HTMLElement) {
  const blocks = blocksBelow(el)
  for (const block of blocks) {
    const hold = held.get(block) ?? { n: 0, own: block.style.willChange }
    if (!hold.n) block.style.willChange = "transform"
    hold.n++
    held.set(block, hold)
  }
  let done = false
  return () => {
    if (done) return
    done = true
    // From the next frame on, so a panel turned around midway hands its hold to the way back.
    const letGo = () => {
      for (const block of blocks.splice(0, SLICE)) {
        const hold = held.get(block)
        if (!hold || --hold.n) continue
        block.style.willChange = hold.own
        held.delete(block)
      }
      if (blocks.length) requestAnimationFrame(letGo)
    }
    requestAnimationFrame(letGo)
  }
}

/** `onTransitionRun` for a panel that opens and closes on its height. */
function holdBelowPanel(e: React.TransitionEvent<HTMLElement>) {
  const el = e.currentTarget
  // React copies `propertyName` onto its event for `transitionend` alone.
  if (e.target !== el || e.nativeEvent.propertyName !== "height") return
  const run = el.getAnimations().find((a) => (a as CSSTransition).transitionProperty === "height")
  if (!run) return
  const release = holdBelow(el)
  run.finished.then(release, release)
}

export { holdBelow, holdBelowPanel }
