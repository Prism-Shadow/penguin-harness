"use client"

import * as React from "react"

/*
 * One indicator that moves to an item instead of each item filling on its own (DESIGN.md §Motion):
 * the segmented control's chip, the pill tab, the dock's active tab, the glide highlight. `place`
 * measures the item's box in the root's coordinates (undoing a scale an ancestor runs, so a popup
 * growing in around it does not skew it) and writes it to the indicator as `--indicator-x/-y/-w/-h`; the
 * `motion-indicator` utility turns that into `translate`, `width` and `height` on spatial.fast.
 * The root takes `data-indicator` once the indicator stands on something, so an item's own fill
 * can give way to it. A snap (the first placement, a resize, a font arriving) sets `data-snap` for
 * one style pass, so the indicator lands without a transition; only a change of selection glides.
 * The root must be positioned and the indicator one of its children.
 */
const VARS = ["--indicator-x", "--indicator-y", "--indicator-w", "--indicator-h"]

function place(root: HTMLElement, fill: HTMLElement, item: HTMLElement, snap: boolean) {
  if (!item.offsetWidth) return
  // Fractional boxes, so the chip sits exactly where the item's own would; divided by any scale
  // an ancestor is running (a popup growing in), which the layout widths do not have.
  const r = root.getBoundingClientRect()
  const b = item.getBoundingClientRect()
  let k = r.width / root.offsetWidth
  if (!k || Math.abs(r.width - root.offsetWidth) < 1) k = 1
  const s = fill.style
  const box = [
    (b.left - r.left) / k + root.scrollLeft - root.clientLeft,
    (b.top - r.top) / k + root.scrollTop - root.clientTop,
    b.width / k,
    b.height / k,
  ].map((v) => `${v}px`)
  const shown = root.hasAttribute("data-indicator")
  // Already there: a resize that moved nothing must not cut a glide short.
  if (shown && VARS.every((v, i) => s.getPropertyValue(v) === box[i])) return
  if (!shown) snap = true
  if (snap) fill.setAttribute("data-snap", "")
  VARS.forEach((v, i) => s.setProperty(v, box[i]))
  root.setAttribute("data-indicator", "")
  if (snap) {
    // Apply the new place with no transition, then hand the next change back to the glide.
    void fill.offsetWidth
    fill.removeAttribute("data-snap")
  }
}

/**
 * Keeps `fill` on the item of `root` that `selected` matches (the item is the root's child that
 * holds the match; with `exact`, the match itself): it snaps there on mount and whenever the items
 * resize, and glides there when the selection changes, from a click and from the arrow keys alike.
 */
function useIndicator(
  root: React.RefObject<HTMLElement | null>,
  fill: React.RefObject<HTMLElement | null>,
  selected: string,
  exact = false
) {
  React.useLayoutEffect(() => {
    const el = root.current
    const f = fill.current
    if (!el || !f) return
    const update = (snap: boolean) => {
      let item = el.querySelector<HTMLElement>(selected)
      while (!exact && item && item.parentElement !== el) item = item.parentElement
      if (item) place(el, f, item, snap)
      else el.removeAttribute("data-indicator")
    }
    update(true)
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => update(true))
    const watch = () => {
      if (!ro) return
      ro.observe(el)
      for (const c of el.children) if (c !== f) ro.observe(c)
    }
    watch()
    const mo = new MutationObserver(() => {
      watch()
      update(false)
    })
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected", "data-active"] })
    return () => {
      ro?.disconnect()
      mo.disconnect()
    }
  }, [root, fill, selected, exact])
}

export { place, useIndicator }
