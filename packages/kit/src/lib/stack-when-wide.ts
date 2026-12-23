import * as React from "react"
import { hasNativeRO } from "./env"

const useIsomorphicLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

// `data-one-row` puts a close button that stands in the corner back into the row, so the row measures
// the same in either layout and the decision can't swing.
function applyOneRowStyle(el: HTMLElement): string | null {
  const saved = el.getAttribute("style")
  el.dataset.oneRow = ""
  el.style.setProperty("width", "max-content", "important")
  el.style.setProperty("max-width", "none", "important")
  el.style.setProperty("flex-wrap", "nowrap", "important")
  return saved
}

function restoreStyle(el: HTMLElement, saved: string | null) {
  delete el.dataset.oneRow
  if (saved === null) el.removeAttribute("style")
  else el.setAttribute("style", saved)
}

/** Fixes an element at `height`, so nothing measured inside it changes the layout around it. */
function holdHeight(el: HTMLElement, height: number): string | null {
  const saved = el.getAttribute("style")
  for (const property of ["height", "min-height", "max-height"])
    el.style.setProperty(property, `${height}px`, "important")
  return saved
}

/** The width an element takes on one row: its max-content width, whatever the current layout. */
function oneRowWidth(actions: HTMLElement) {
  const saved = applyOneRowStyle(actions)
  const width = actions.getBoundingClientRect().width
  restoreStyle(actions, saved)
  return width
}

type StackJob = {
  actions: HTMLElement
  container: HTMLElement
  title?: string
  titleEl: HTMLElement | null
}

const activeStackJobs = new Set<StackJob>()
const stackJobsByTarget = new WeakMap<Element, Set<StackJob>>()
let sharedStackRO: ResizeObserver | null = null
let fontsListenerAttached = false

function attachTarget(ro: ResizeObserver, target: Element, job: StackJob) {
  let jobs = stackJobsByTarget.get(target)
  if (!jobs) {
    jobs = new Set()
    stackJobsByTarget.set(target, jobs)
    ro.observe(target)
  }
  jobs.add(job)
}

function detachTarget(ro: ResizeObserver, target: Element, job: StackJob) {
  const jobs = stackJobsByTarget.get(target)
  if (!jobs) return
  jobs.delete(job)
  if (jobs.size === 0) {
    stackJobsByTarget.delete(target)
    ro.unobserve(target)
  }
}

function runStackBatch(jobs: Iterable<StackJob>) {
  // Phase 1: read container geometry while layout is clean (zero writes yet).
  const active: Array<{
    job: StackJob
    height: number
    room: number
    gap: number
    iconColumn: number
    titleEl: HTMLElement | null
    savedActionsStyle: string | null
    actionsWidth: number
    stacked: boolean
  }> = []
  for (const job of jobs) {
    const { actions, container, title } = job
    if (!actions.isConnected || !container.isConnected) continue
    if (actions.getClientRects().length === 0) continue
    const style = getComputedStyle(container)
    const room =
      container.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight)
    const titleEl = title ? container.querySelector<HTMLElement>(`:scope > ${title}`) : null
    const gap = titleEl ? Number.parseFloat(style.columnGap) || 0 : 0
    const icon = titleEl ? container.querySelector(":scope > svg") : null
    const iconColumn = icon ? icon.getBoundingClientRect().width + gap : 0
    active.push({
      job,
      height: container.getBoundingClientRect().height,
      room,
      gap,
      iconColumn,
      titleEl,
      savedActionsStyle: null,
      actionsWidth: 0,
      stacked: false,
    })
  }
  if (active.length === 0) return

  // While it is measured, a container keeps its height. Actions wrapped over two rows go back to one
  // for the reading, and the browser would lay the page out around a shorter notice: a transcript
  // above it, scrolled to its end, is clamped to the taller viewport and left short of its end.
  const heldStyles = new Map<HTMLElement, string | null>()
  for (const { job, height } of active) {
    if (!heldStyles.has(job.container)) heldStyles.set(job.container, holdHeight(job.container, height))
  }

  // Phase 2: measure every actions element's true max-content width in one batched write->read->restore pass.
  for (const item of active) {
    item.savedActionsStyle = applyOneRowStyle(item.job.actions)
  }
  for (const item of active) {
    item.actionsWidth = item.job.actions.getBoundingClientRect().width
    item.stacked = item.actionsWidth > item.room / 2 + 0.5
  }
  for (const item of active) {
    restoreStyle(item.job.actions, item.savedActionsStyle)
  }

  // Phase 3: for items with a title that did not already stack, measure titles' max-content width in one pass.
  const needTitle = active.filter((item) => !item.stacked && item.titleEl !== null)
  if (needTitle.length > 0) {
    const savedTitles = needTitle.map((item) => applyOneRowStyle(item.titleEl!))
    for (const item of needTitle) {
      const titleWidth = item.titleEl!.getBoundingClientRect().width
      item.stacked =
        titleWidth + item.gap + item.actionsWidth > item.room - item.iconColumn + 0.5
    }
    for (let i = 0; i < needTitle.length; i++) {
      restoreStyle(needTitle[i]!.titleEl!, savedTitles[i]!)
    }
  }

  for (const [container, saved] of heldStyles) restoreStyle(container, saved)

  // Phase 4: commit all dataset mutations together.
  for (const item of active) {
    const { container } = item.job
    if (container.dataset.close === "alone") item.stacked = false
    if (item.stacked !== ("stacked" in container.dataset)) {
      if (item.stacked) container.dataset.stacked = ""
      else delete container.dataset.stacked
    }
  }
}

function getSharedStackRO(): ResizeObserver {
  if (!sharedStackRO) {
    sharedStackRO = new ResizeObserver((entries) => {
      const batch = new Set<StackJob>()
      for (const entry of entries) {
        const jobs = stackJobsByTarget.get(entry.target)
        if (jobs) for (const job of jobs) batch.add(job)
      }
      if (batch.size > 0) runStackBatch(batch)
    })
  }
  if (!fontsListenerAttached && typeof document !== "undefined" && document.fonts) {
    fontsListenerAttached = true
    document.fonts.addEventListener?.("loadingdone", () => {
      if (activeStackJobs.size > 0) runStackBatch(activeStackJobs)
    })
  }
  return sharedStackRO
}

/**
 * Trailing actions beside a title (AlertAction, CardAction) may take at most half their container.
 * When their one-row width is more than that, the container gets `data-stacked` and its recipe moves
 * them to a row of their own under the text, instead of wrapping one action alone onto a second
 * line beside a squeezed title. The decision compares the actions' max-content width with half the
 * container's content width; neither depends on the current state, so it cannot oscillate.
 * With `title` (a selector for the title, a child of the container), they also stack when the title
 * would not sit on one line beside them (a leading icon's column counted), so no word wraps alone.
 * A close button by itself (AlertAction's `data-close="alone"`) never stacks.
 */
function useStackWhenWide(ref: React.RefObject<HTMLElement | null>, { title }: { title?: string } = {}) {
  useIsomorphicLayoutEffect(() => {
    const actions = ref.current
    const container = actions?.parentElement
    if (!actions || !container || typeof ResizeObserver === "undefined") return
    if (!hasNativeRO()) {
      const update = () => {
        if (actions.getClientRects().length === 0) return
        const style = getComputedStyle(container)
        const room =
          container.clientWidth -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight)
        const actionsWidth = oneRowWidth(actions)
        let stacked = actionsWidth > room / 2 + 0.5
        const titleEl = title ? container.querySelector<HTMLElement>(`:scope > ${title}`) : null
        if (!stacked && titleEl) {
          const gap = Number.parseFloat(style.columnGap) || 0
          const icon = container.querySelector(":scope > svg")
          const iconColumn = icon ? icon.getBoundingClientRect().width + gap : 0
          stacked = oneRowWidth(titleEl) + gap + actionsWidth > room - iconColumn + 0.5
        }
        if (container.dataset.close === "alone") stacked = false
        if (stacked !== ("stacked" in container.dataset)) {
          if (stacked) container.dataset.stacked = ""
          else delete container.dataset.stacked
        }
      }
      update()
      const observer = new ResizeObserver(update)
      observer.observe(container)
      observer.observe(actions)
      const titleEl = title ? container.querySelector(`:scope > ${title}`) : null
      if (titleEl) observer.observe(titleEl)
      const fonts = typeof document === "undefined" ? undefined : document.fonts
      fonts?.addEventListener?.("loadingdone", update)
      return () => {
        observer.disconnect()
        fonts?.removeEventListener?.("loadingdone", update)
        delete container.dataset.stacked
      }
    }
    const titleEl = title ? container.querySelector<HTMLElement>(`:scope > ${title}`) : null
    const job: StackJob = { actions, container, title, titleEl }
    activeStackJobs.add(job)
    const ro = getSharedStackRO()
    attachTarget(ro, container, job)
    attachTarget(ro, actions, job)
    if (titleEl) attachTarget(ro, titleEl, job)
    return () => {
      activeStackJobs.delete(job)
      detachTarget(ro, container, job)
      detachTarget(ro, actions, job)
      if (titleEl) detachTarget(ro, titleEl, job)
      if (!stackJobsByTarget.has(container)) delete container.dataset.stacked
    }
  }, [ref, title])
}

export { useStackWhenWide }
