"use client"

import * as React from "react"
import { laneTiming, prefersReducedMotion, timingOf } from "./presence"

/*
 * The message box's layouts, decided by what is in it (DESIGN.md §Motion). `data-inline` on the
 * form: the text shares one line with the controls. Without it the text has the box's whole width
 * and the controls a row under it. `data-expanded`: the box fills the room it stands in.
 *
 * A change of layout happens once, in the frame that asks for it, and the way there is drawn with
 * transforms and opacity alone: the box stands on its bottom edge, so the "+", the microphone and
 * send stay put, and its top edge, the text, the expand button and what stands over the box glide
 * from where they were drawn to where they now are. While the box grows, what is new in it stands in
 * its final place and shows as the top edge passes it: nothing is ever drawn outside the box. The
 * clip that does this is a wrapper that travels with the edge, and what is in it travels back.
 * Turning back midway starts from the drawn frame. The text element is never moved in the tree, so
 * the caret, the selection, undo and a composition (an IME) go through every change. A line typed
 * into a box that is already tall appears at once: the text never waits for a motion.
 *
 * Typing measures the text on a canvas, not in the page, so a key that changes nothing about the
 * layout lays nothing out here. Sizes are read after layout, in a ResizeObserver, whose first report
 * comes before the box is first painted: a page that opens is laid out once, not once for the box.
 */

/** Text that shrinks goes back to the one line once it is this much narrower than it (px). */
const SLACK = 24

type Parts = {
  form: HTMLFormElement
  box: HTMLElement
  text: HTMLTextAreaElement
  corner: HTMLElement | null
  dock: HTMLElement | null
  room: HTMLElement | null
}

/** Where things stand at rest: heights, and offsets from the box's bottom corners. */
type Rest = {
  height: number
  width: number
  head: number
  body: number
  scroll: number
  value: string
  text: Point
  corner: Point | null
}
type Point = [x: number, y: number]
type Glide = { part: "box" | "text" | "corner" | "over"; by: Point; animation: Animation }

let ruler: CanvasRenderingContext2D | null | undefined

/** The width of one line of text, measured off the page. */
function lineWidth(text: string, font: string, spacing: string) {
  if (ruler === undefined) {
    ruler = typeof CanvasRenderingContext2D === "undefined" ? null : document.createElement("canvas").getContext("2d")
  }
  if (!ruler) return 0
  ruler.font = font
  ruler.letterSpacing = spacing
  return ruler.measureText(text).width
}

const px = (value: string) => parseFloat(value) || 0

const observes = () => typeof ResizeObserver !== "undefined"

const header = (box: HTMLElement) => box.querySelector<HTMLElement>(".pk-prompt-input-header")

function createLayout(parts: () => Parts | null) {
  const want = { inline: false, expanded: false, hints: [] as readonly string[] }
  let rest: Rest | null = null
  let glides: Glide[] = []
  // The text's room on the one line, what stands beside it there, and the text's type.
  let room = 0
  let beside = 0
  let lineHeight = 0
  let font = ""
  let spacing = "0px"
  let measured = { text: "", width: 0 }
  // The text's own width as laid out now, and the hint shown for it.
  let line = 0
  let hinted = ""
  // Text that wrapped on the one line although it measured as fitting: not tried again.
  let wrapped = { text: "", room: 0 }
  let settled = false
  // What an expanded box lies over.
  let covered: Element[] = []

  /** What the box lies over takes no focus while it does. */
  const cover = (dock: HTMLElement, room: HTMLElement, on: boolean) => {
    for (const el of covered) el.removeAttribute("inert")
    covered = []
    if (!on) return
    for (let el: Element = dock; el !== room; el = el.parentElement!)
      for (const beside of el.parentElement!.children)
        if (beside !== el && !beside.hasAttribute("inert")) {
          beside.setAttribute("inert", "")
          covered.push(beside)
        }
  }

  /** The longest hint its line holds whole, or none: never one cut in the middle of a word. */
  const hint = (text: HTMLTextAreaElement) => {
    if (!want.hints.length || !line) return
    hinted = want.hints.join("\n")
    const fitting = want.hints.find((h) => lineWidth(h, font, spacing) <= line) ?? ""
    if (text.placeholder !== fitting) text.placeholder = fitting
  }

  /** How far down in the box an element stands. Offsets ignore transforms, so a glide does not show in them. */
  const place = (el: HTMLElement, box: HTMLElement): Point => {
    let x = 0
    let y = 0
    for (let at: Element | null = el; at instanceof HTMLElement && at !== box; at = at.offsetParent) {
      x += at.offsetLeft
      y += at.offsetTop
    }
    return [x, y]
  }

  const read = ({ form, box, text, corner }: Parts): Rest => {
    const cs = getComputedStyle(text)
    const height = box.offsetHeight
    const width = box.offsetWidth
    const inner = text.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)
    font = cs.font
    spacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing
    lineHeight = px(cs.lineHeight)
    if (height) {
      line = inner
      if (form.hasAttribute("data-inline")) {
        room = inner
        beside = width - inner
      } else if (beside) {
        room = width - beside
      }
      hint(text)
    }
    const [x, y] = place(text, box)
    return {
      height,
      width,
      head: header(box)?.offsetHeight ?? 0,
      body: text.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom),
      scroll: text.scrollTop,
      value: text.value,
      text: [
        x + px(cs.borderLeftWidth) + px(cs.paddingLeft),
        y + px(cs.borderTopWidth) + px(cs.paddingTop) - height,
      ],
      corner: corner && [corner.offsetLeft - width, corner.offsetTop - height],
    }
  }

  /** Brings the caret back into view in a text that has another height than before. */
  const seeCaret = (text: HTMLTextAreaElement) => {
    const { value, selectionEnd: caret, clientHeight: height } = text
    if (text.scrollHeight <= height) return
    let foot = text.scrollHeight
    if (caret < value.length) {
      foot = 0
      for (const part of value.slice(0, caret).split("\n")) foot += Math.max(1, Math.ceil(lineWidth(part, font, spacing) / (line || 1))) * lineHeight
      if (foot - lineHeight >= text.scrollTop && foot <= text.scrollTop + height) return
      foot += height / 2
    }
    text.scrollTop = foot - height
  }

  const fits = ({ form, text }: Parts) => {
    if (!want.inline || want.expanded) return false
    if (form.querySelector('[data-slot="prompt-input-header"]:not(:empty)')) return false
    if (text.value.includes("\n")) return false
    const value = text.value.trimEnd()
    if (!value || !room) return true
    // No glyph is this narrow: a long text need not be measured to be too long.
    if (value.length > room / 2 || (value === wrapped.text && room <= wrapped.room)) return false
    if (value !== measured.text) measured = { text: value, width: lineWidth(value, font, spacing) }
    return measured.width <= room - (form.hasAttribute("data-inline") ? 1 : SLACK)
  }

  const stop = () => {
    for (const glide of glides) glide.animation.cancel()
    glides = []
  }

  /** Where things are drawn now: at rest, less what their glides still have to go. */
  const drawn = (at: Rest): Rest => {
    const now = { ...at }
    for (const { part, by, animation } of glides) {
      const left = 1 - (animation.effect?.getComputedTiming().progress ?? 1)
      if (part === "box") now.height -= by[1] * left
      else if (part === "over") continue
      else if (now[part]) now[part] = [now[part][0] + by[0] * left, now[part][1] + by[1] * left]
    }
    return now
  }

  const move = (p: Parts, from: Rest, to: Rest, opens: boolean) => {
    const { form, box, text, corner, dock, room: around } = p
    const rise = to.height - from.height
    const timing = rise < 0 ? laneTiming(form, "exit", "spatial-fast") : laneTiming(form, "layout", "spatial-default")
    /** `back`: how far the wrapper around it travels, which it makes up for. */
    const glide = (part: Glide["part"], el: Element, by: Point, pseudoElement?: string, back = 0) => {
      if (Math.abs(by[0]) < 0.5 && Math.abs(by[1]) < 0.5 && !back) return
      const animation = el.animate({ translate: [`${by[0]}px ${by[1] - back}px`, "0px 0px"] }, { ...timing, pseudoElement })
      glides.push({ part, by, animation })
      return animation
    }
    const fade = (el: Element) =>
      glides.push({ part: "over", by: [0, 0], animation: el.animate([{ opacity: 0, offset: 0 }], timingOf(form, "effects-fast")) })
    const surface = box.querySelector<HTMLElement>(".pk-prompt-input-surface")
    const clip = rise > 0 && surface ? text.closest(".pk-prompt-input-body")?.firstElementChild : null
    if (surface && rise) {
      box.style.setProperty("--travel", `${Math.abs(rise)}px`)
      if (clip) {
        const [, head] = place(clip as HTMLElement, box)
        const foot = to.height - head - (clip as HTMLElement).offsetHeight
        box.style.setProperty("--head", `${head}px`)
        // Text that comes from the one line starts lower than its new room, where the controls are.
        box.style.setProperty("--foot", `${from.text[1] + lineHeight > 1 - foot ? foot : 0}px`)
      }
      form.setAttribute("data-moving", rise > 0 ? "up" : "down")
      const top = glide("box", surface, [0, rise], "::before")
      if (top) top.onfinish = () => form.removeAttribute("data-moving")
      else form.removeAttribute("data-moving")
    }
    // The same words, on as many lines or one more, travel with the box; not from above it, where a
    // long text was scrolled to. Others (a paste, a message sent, whose hint is back) stand in their
    // place at once.
    const same = (!from.value || from.value[0] === to.value[0]) && to.body < from.body + lineHeight * 1.5
    const above = from.scroll >= lineHeight && !to.scroll
    const scrolled = to.scroll - from.scroll
    const by: Point = opens || (same && !above) ? [from.text[0] - to.text[0], from.text[1] - to.text[1] + scrolled] : [0, 0]
    if (clip) glide("over", clip, [0, rise])
    glide("text", text, by, undefined, clip ? rise : 0)
    if (!clip && !by[0] && !by[1] && from.value !== to.value) fade(text)
    // The files and chips over the text go with the top edge; new ones stand still.
    const head = header(box)
    if (head?.offsetHeight && (rise > 0 || from.head === to.head)) {
      glide("over", head, [0, rise])
      if (from.head !== to.head) for (const el of head.children) glide("over", el, [0, 0], undefined, rise)
    }
    if (corner && to.corner) {
      const was = from.corner ?? [to.corner[0], to.corner[1] + Math.max(rise, 0)]
      glide("corner", corner, [was[0] - to.corner[0], was[1] - to.corner[1]])
      if (!from.corner) fade(corner)
    }
    // What stands over the box, in the dock, and the scroller's own button above it.
    if (!dock || !rise) return
    // The ground that covers the page comes with the box.
    if (opens && rise > 0) glides.push({ part: "over", by: [0, 0], animation: dock.animate({ opacity: [0, 1] }, { ...timing, pseudoElement: "::before" }) })
    for (let el: Element = form; el !== dock; el = el.parentElement!)
      for (let over = el.previousElementSibling; over; over = over.previousElementSibling) glide("over", over, [0, rise])
    for (const button of around?.querySelectorAll(".pk-message-scroller-button") ?? []) glide("over", button, [0, rise])
  }

  const lay = (p: Parts, inline: boolean) => {
    const { form, dock, room: around } = p
    const from = rest && drawn(rest)
    const opens = want.expanded !== form.hasAttribute("data-expanded")
    stop()
    if (opens && dock && around) {
      // The dock leaves the column to fill it; the room it had stays, to the fraction of a pixel,
      // so the page does not move.
      around.style.paddingBottom = want.expanded ? `${dock.getBoundingClientRect().height + px(getComputedStyle(dock).marginTop)}px` : ""
      dock.toggleAttribute("data-expanded", want.expanded)
      cover(dock, around, want.expanded)
    }
    form.toggleAttribute("data-inline", inline)
    form.toggleAttribute("data-expanded", want.expanded)
    form.removeAttribute("data-moving")
    if (opens) seeCaret(p.text)
    rest = read(p)
    const visible = from?.height && settled && rest.height && getComputedStyle(form).visibility === "visible"
    if (visible && typeof form.animate === "function" && !prefersReducedMotion(form)) move(p, from, rest, opens)
  }

  /** After a change to what is in the box: lays it out again if that asks for another layout. */
  const update = () => {
    const p = parts()
    if (!p) return
    const inline = fits(p)
    // An empty box is on the one line at any width, so it need not be read to be laid out.
    if (!rest && inline && !p.text.value && observes()) {
      p.form.setAttribute("data-inline", "")
      return
    }
    const same = inline === p.form.hasAttribute("data-inline") && want.expanded === p.form.hasAttribute("data-expanded")
    if (!same || !rest) {
      lay(p, inline)
      // The one line's room is known only once it was laid out.
      if (inline && !fits(p)) lay(p, false)
      return
    }
    rest.value = p.text.value
    if (hinted !== want.hints.join("\n")) hint(p.text)
  }

  /** After the page is laid out: the box's width, its text or what is above the text changed. */
  const resized = () => {
    const p = parts()
    if (!p || !p.box.offsetHeight) return
    const before = rest
    const inline = p.form.hasAttribute("data-inline")
    // A list opened under a long text (the "/" commands) takes its room from it: the end stays in view.
    if (want.expanded) seeCaret(p.text)
    const now = read(p)
    if (inline && p.text.scrollHeight > lineHeight * 1.5) {
      wrapped = { text: p.text.value.trimEnd(), room }
      return lay(p, false)
    }
    if (before && inline !== fits(p)) return lay(p, !inline)
    const from = before && drawn(before)
    rest = now
    // A row came or went over the text (files, chips): the top edge travels there.
    if (from?.height && before && before.height !== now.height && before.body === now.body && before.width === now.width) {
      if (!settled || prefersReducedMotion(p.form)) return
      stop()
      move(p, from, now, true)
    }
  }

  const start = () => {
    const p = parts()
    if (!p) return
    // What a page restores just after it mounts (a draft, its files) is drawn as it stands.
    const frame = requestAnimationFrame(() => {
      settled = true
    })
    const observer = observes() ? new ResizeObserver(resized) : null
    observer?.observe(p.box)
    observer?.observe(p.text)
    // A browser that puts text in place of a selection takes the selection out first and lays the
    // page out in between. The box would be lower for that moment, and a transcript at its end
    // would lose its place. So the text keeps its height until the edit is done.
    const { text } = p
    const scrolled = () => {
      if (rest) rest.scroll = text.scrollTop
    }
    text.addEventListener("scroll", scrolled, { passive: true })
    const release = () => void text.style.removeProperty("min-height")
    const hold = () => {
      if (text.selectionStart === text.selectionEnd || !text.offsetHeight) return
      // offsetHeight is rounded; a pixel too many is never drawn, one too few would move the page.
      text.style.setProperty("min-height", `${text.offsetHeight + 1}px`, "important")
      requestAnimationFrame(release)
    }
    text.addEventListener("beforeinput", hold)
    text.addEventListener("input", release)
    return () => {
      cancelAnimationFrame(frame)
      text.removeEventListener("scroll", scrolled)
      text.removeEventListener("beforeinput", hold)
      text.removeEventListener("input", release)
      release()
      observer?.disconnect()
      stop()
      if (!p.dock || !p.room) return
      p.room.style.paddingBottom = ""
      p.dock.removeAttribute("data-expanded")
      cover(p.dock, p.room, false)
    }
  }

  return { want, update, start }
}

export function usePromptInputLayout(
  formRef: React.RefObject<HTMLFormElement | null>,
  boxRef: React.RefObject<HTMLElement | null>,
  textRef: React.RefObject<HTMLTextAreaElement | null>,
  { inline, expanded, hints }: { inline: boolean; expanded: boolean; hints: React.RefObject<readonly string[]> }
) {
  const [layout] = React.useState(() =>
    createLayout(() => {
      const form = formRef.current
      const box = boxRef.current
      const text = textRef.current
      if (!form || !box || !text) return null
      const dock = form.closest<HTMLElement>('[data-slot="prompt-input-dock"]')
      return {
        form,
        box,
        text,
        dock,
        corner: box.querySelector<HTMLElement>(".pk-prompt-input-expand"),
        room: dock?.closest<HTMLElement>("[data-prompt-input-room]") ?? null,
      }
    })
  )
  React.useLayoutEffect(() => layout.start(), [layout])
  // Every render, since any of them may have changed the text or a row above it; it reads nothing
  // from the page unless the layout changes.
  React.useLayoutEffect(() => {
    layout.want.inline = inline
    layout.want.expanded = expanded
    layout.want.hints = hints.current
    layout.update()
  })
  return layout.update
}

/*
 * The row under the box gives way in steps as it narrows, by what its own words need, not by set
 * widths. Parts marked `data-leave` go in the order of their numbers, one step each, and stay for a
 * screen reader; `data-come` marks what shows from its step on, in a part's place. An item marked
 * `data-shorten` may be cut with an ellipsis from its step on, down to `SHORTEST_REM`. After the
 * last word the marks move closer together (`data-tight` on the row). What each step needs is
 * measured when the words change; a narrowing row (a panel's edge dragged) only compares.
 */
/** What a shortened item keeps: its mark and some eight letters. Fewer say nothing. */
const SHORTEST_REM = 6.25

type Step = { need: number; least: string[] }

export function useDetailsFit(ref: React.RefObject<HTMLElement | null>) {
  React.useLayoutEffect(() => {
    const row = ref.current
    if (!row || !observes()) return
    let steps: Step[] = []
    let shown = -1
    let last = 0
    let height = 0
    const names = () => [...row.querySelectorAll<HTMLElement>(":scope > [data-shorten]")]
    const show = (n: number) => {
      if (n === shown) return
      shown = n
      for (const el of row.querySelectorAll<HTMLElement>("[data-leave]")) el.toggleAttribute("data-gone", Number(el.dataset.leave) <= n)
      for (const el of row.querySelectorAll<HTMLElement>("[data-come]")) el.toggleAttribute("hidden", Number(el.dataset.come) > n)
      row.toggleAttribute("data-tight", n > last)
      const least = steps[n]?.least
      if (least) names().forEach((el, i) => (el.style.minWidth = least[i]!))
    }
    const fit = () => {
      const width = row.offsetWidth
      if (!width) return
      const n = steps.findIndex((step) => step.need <= width)
      show(n < 0 ? steps.length - 1 : n)
    }
    const measure = () => {
      height = row.offsetHeight
      steps = []
      shown = -1
      if (!height) return
      const floor = SHORTEST_REM * px(getComputedStyle(document.documentElement).fontSize)
      last = Math.max(0, ...[...row.querySelectorAll<HTMLElement>("[data-leave]")].map((el) => Number(el.dataset.leave)))
      const items = names()
      for (const el of items) el.style.minWidth = "max-content"
      row.style.width = "max-content"
      for (let n = 0; n <= last + 1; n++) {
        show(n)
        const natural = items.map((el) => el.getBoundingClientRect().width)
        const least = natural.map((width, i) => (n < Number(items[i]!.dataset.shorten) ? width : Math.min(width, floor)))
        const spare = natural.reduce((sum, width, i) => sum + width - least[i]!, 0)
        steps.push({ need: Math.ceil(row.getBoundingClientRect().width - spare), least: least.map((width) => `${width}px`) })
      }
      row.style.width = ""
      shown = -1
      fit()
    }
    const words = new MutationObserver(measure)
    words.observe(row, { childList: true, characterData: true, subtree: true })
    // Its first report, after the page is laid out and before it is painted, measures the row.
    const size = new ResizeObserver(() => (row.offsetHeight === height && steps.length ? fit() : measure()))
    size.observe(row)
    // Another font, other widths.
    document.fonts?.addEventListener("loadingdone", measure)
    return () => {
      words.disconnect()
      size.disconnect()
      document.fonts?.removeEventListener("loadingdone", measure)
    }
  }, [ref])
}
