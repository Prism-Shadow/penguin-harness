"use client"

import * as React from "react"
import { AnimatePresence, LayoutGroup, LazyMotion, m, useReducedMotion, type Transition } from "motion/react"

import { spring } from "../lib/spring"
import { cn } from "../lib/utils"

/*
 * The kit's one use of `motion` (DESIGN.md §Motion, "CSS or motion"): rows that leave, insert and
 * reorder. Loaded through LazyMotion with `strict`, so only `m.*` components render.
 *
 * Feature set: `domLayout` (animations, exit and `layout`); nothing here drags, so not `domMax`.
 * It is imported on demand (lib/motion-features), so a bundler puts it in its own chunk: the page
 * pays about 6 KB gzip for `m` up front and loads the rest (about 45 KB gzip with motion 15) after
 * the first render, which never animates anyway (`initial={false}`).
 */

const token = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim()
const toMs = (v: string) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000) || 0

// A CSS `linear()` easing token as a function, for timing in `motion` (which takes no CSS curve).
function linearEase(src: string): ((t: number) => number) | undefined {
  const m = /^linear\((.*)\)$/.exec(src.trim())
  if (!m) return undefined
  const pts: { v: number; at?: number }[] = []
  for (const part of m[1].split(",")) {
    const [v, ...stops] = part.trim().split(/\s+/).map(parseFloat)
    if (!stops.length) pts.push({ v })
    for (const at of stops) pts.push({ v, at: at / 100 })
  }
  if (pts.length < 2) return undefined
  pts[0].at ??= 0
  pts[pts.length - 1].at ??= 1
  // Stops without a place share the room between their neighbours evenly, in order.
  for (let i = 1, last = 0; i < pts.length; i++) {
    if (pts[i].at == null) continue
    const from = pts[last].at!
    const to = Math.max(pts[i].at!, from)
    for (let j = last + 1; j < i; j++) pts[j].at = from + ((to - from) * (j - last)) / (i - last)
    pts[i].at = to
    last = i
  }
  return (t) => {
    let i = 1
    while (i < pts.length - 1 && pts[i].at! < t) i++
    const a = pts[i - 1]
    const b = pts[i]
    const span = b.at! - a.at!
    return span > 0 ? a.v + ((b.v - a.v) * (t - a.at!)) / span : b.v
  }
}

// The kit spring `family-speed` as a `motion` tween: the CSS token's duration and curve, so a move
// lasts the token's time whatever its distance. `hold` stretches it to that spring's duration,
// still finishing on the first one's curve (an exit that waits for its neighbours to settle).
function tweenOf(el: Element, name: string, hold?: string) {
  const ms = toMs(token(el, `--duration-spring-${name}`))
  const ease = linearEase(token(el, `--ease-spring-${name}`))
  if (!ms || !ease) return undefined
  const total = hold ? Math.max(ms, toMs(token(el, `--duration-spring-${hold}`))) : ms
  const k = total / ms
  return { type: "tween" as const, duration: total / 1000, ease: (t: number) => (t * k >= 1 ? 1 : ease(t * k)) }
}

type ListTransitions = { layout: Transition; enter: Transition; exit: Transition }

const none: Transition = { duration: 0 }
const still: ListTransitions = { layout: none, enter: none, exit: none }

/** The enclosing MotionList's transitions (`still` while filtering, say). */
const TransitionsContext = React.createContext<ListTransitions | null>(null)

/*
 * A move runs on spatial.default's token (duration and curve) whatever its distance, so a row a
 * few pixels off settles in the token's time instead of a flicker, and a far move does not drag
 * on. A leaving row fades on effects.fast's curve but is removed only once its neighbours have
 * closed the gap (spatial.default), so no collapse around it is cut short. Under
 * `prefers-reduced-motion` a row enters, leaves and gives up its place at once: a fade would leave
 * it drawn over the row that has already taken its place.
 */
function useListTransitions(animate: boolean): ListTransitions {
  const reduce = useReducedMotion()
  return React.useMemo(() => {
    if (!animate || reduce) return still
    const root = typeof document === "undefined" ? undefined : document.documentElement
    const tween = (name: string, hold?: string) => (root ? tweenOf(root, name, hold) : undefined)
    return {
      layout: tween("spatial-default") ?? spring.spatial.default,
      enter: spring.effects.default satisfies Transition,
      exit: tween("effects-fast", "spatial-default") ?? spring.effects.fast,
    }
  }, [reduce, animate])
}

const loadFeatures = () => import("../lib/motion-features").then((mod) => mod.default)

const motionTypes = new Map<unknown, React.ElementType>()
/** `m.li` for a tag, `m.create(Component)` (cached) for a component. */
function motionOf(type: React.ElementType): React.ElementType {
  if (typeof type === "string") return (m as unknown as Record<string, React.ElementType>)[type] ?? m.div
  let made = motionTypes.get(type)
  if (!made) {
    made = m.create(type as React.ComponentType<Record<string, unknown>>) as React.ElementType
    motionTypes.set(type, made)
  }
  return made
}

type MotionListProps = {
  children?: React.ReactNode
  /**
   * Set `false` for a change that should be instant, such as rows filtered by what the person is
   * typing (no motion on frequent keyboard actions). Defaults to `true`.
   */
  animate?: boolean
  /**
   * Animate the rows present on the first render too. Off by default: nothing animates on page
   * load (DESIGN.md §Motion).
   */
  initial?: boolean
}

// A leaving row fades out (`spring.effects.fast`) while the rows around it close the gap
// (`spring.spatial.default`), and a new row fades in where it lands.
/**
 * Animates the keyed `MotionItem`s inside it as they leave, insert and reorder. It renders no
 * element of its own: put it inside the list element, which must be positioned (`relative`), since
 * a leaving row is lifted out of the flow.
 */
function MotionList({ children, initial = false, animate = true }: MotionListProps) {
  const t = useListTransitions(animate)
  return (
    <LazyMotion features={loadFeatures} strict>
      <TransitionsContext.Provider value={t}>
        {/* Lifting a leaving row out of the flow measures it. A row that leaves at once has no
            fade to lift. */}
        <AnimatePresence initial={initial} mode={animate ? "popLayout" : "sync"}>
          {children}
        </AnimatePresence>
      </TransitionsContext.Provider>
    </LazyMotion>
  )
}

/**
 * Lets a row move between MotionLists (from Today to Pinned, say): give the row the same
 * `layoutId` in both lists and put both inside one MotionListGroup, and it travels from its old
 * place to its new one instead of leaving one list and entering the other.
 */
function MotionListGroup({ children }: { children?: React.ReactNode }) {
  return <LayoutGroup>{children}</LayoutGroup>
}

type MotionItemProps = Omit<React.HTMLAttributes<HTMLElement>, "onAnimationStart" | "onDragStart" | "onDragEnd" | "onDrag"> & {
  /**
   * The element to render as, with its props: `<SidebarMenuItem />`, `<li />`. Defaults to a
   * `div`.
   */
  render?: React.ReactElement<Record<string, unknown>>
  ref?: React.Ref<HTMLElement>
  /** The same id on a row in two lists of one `MotionListGroup` moves it between them. */
  layoutId?: string
  /**
   * Set `false` for a row that takes a place its list already showed (a placeholder it replaces):
   * it is there at once. Defaults to `true`. Leaving and moving animate either way.
   */
  fadeIn?: boolean
  /**
   * What the row's place in the list depends on, the order of the rows for example: the row is
   * measured for a move only as this changes. Without it, every render of the row measures it.
   */
  layoutDependency?: unknown
}

/** One row of a `MotionList`. Give it a stable `key`. */
function MotionItem({ render, className, children, fadeIn = true, layoutDependency, ...props }: MotionItemProps) {
  const listed = React.useContext(TransitionsContext)
  // A row outside any MotionList times itself.
  const fallback = useListTransitions(listed == null)
  const t = listed ?? fallback
  // In a still list the row is told that nothing changed: `motion` would measure it twice, only to
  // put it in its new place in no time. `told` is what it was told last. The next change that is
  // shown is measured from there, also one that brings back the rows `motion` last heard of: it is
  // told of an object of its own then.
  const told = React.useRef({ of: layoutDependency, as: layoutDependency, missed: false })
  let as = layoutDependency
  if (t === still) as = told.current.as ?? "still"
  else if (told.current.missed) as = { of: layoutDependency }
  else if (layoutDependency === told.current.of) as = told.current.as
  React.useLayoutEffect(() => {
    if (t !== still) told.current = { of: layoutDependency, as, missed: false }
    else if (layoutDependency !== told.current.of) told.current.missed = true
  })
  const element = render ?? <div />
  const Comp = motionOf(element.type as React.ElementType)
  const own = element.props as { className?: string; children?: React.ReactNode }
  return (
    <Comp
      {...own}
      {...props}
      data-slot={(own as Record<string, unknown>)["data-slot"] ?? "motion-item"}
      className={cn(own.className, className)}
      layout="position"
      layoutDependency={as}
      initial={fadeIn ? { opacity: 0 } : false}
      animate={{ opacity: 1, transition: t.enter }}
      exit={{ opacity: 0, transition: t.exit }}
      transition={{ layout: t.layout }}
    >
      {children ?? own.children}
    </Comp>
  )
}

export { MotionList, MotionListGroup, MotionItem, type MotionListProps, type MotionItemProps }
