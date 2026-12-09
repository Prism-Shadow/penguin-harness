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

/** Whether the enclosing MotionList animates (`animate={false}` while filtering, say). */
const AnimateContext = React.createContext(true)

/**
 * A zero transition under `prefers-reduced-motion`, or when the list is told not to animate: a
 * row leaves and the rows close up at once.
 */
function useListTransitions() {
  const reduce = useReducedMotion()
  const animate = React.useContext(AnimateContext)
  return React.useMemo(() => {
    if (reduce || !animate) {
      const none: Transition = { duration: 0 }
      return { layout: none, enter: none, exit: none }
    }
    return {
      layout: spring.spatial.default satisfies Transition,
      enter: spring.effects.default satisfies Transition,
      exit: spring.effects.fast satisfies Transition,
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

/**
 * Animates the keyed `MotionItem`s inside it as they leave, insert and reorder: a leaving row
 * fades out (`spring.effects.fast`) while the rows around it close the gap (`spring.spatial.default`),
 * a new row fades in where it lands. It renders no element of its own: put it inside the list
 * element, which must be positioned (`relative`), since a leaving row is lifted out of the flow.
 */
function MotionList({ children, initial = false, animate = true }: MotionListProps) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <AnimateContext.Provider value={animate}>
        <AnimatePresence initial={initial} mode="popLayout">
          {children}
        </AnimatePresence>
      </AnimateContext.Provider>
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
}

/** One row of a `MotionList`. Give it a stable `key`. */
function MotionItem({ render, className, children, ...props }: MotionItemProps) {
  const t = useListTransitions()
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: t.enter }}
      exit={{ opacity: 0, transition: t.exit }}
      transition={{ layout: t.layout }}
    >
      {children ?? own.children}
    </Comp>
  )
}

export { MotionList, MotionListGroup, MotionItem, type MotionListProps, type MotionItemProps }
