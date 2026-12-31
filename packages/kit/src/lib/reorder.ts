"use client"

import * as React from "react"
import { useDrag, type DragHandlers, type DragOver, type DragSource } from "./drag"
import { DragFold } from "./drag-fold"
import { DragRoom } from "./drag-room"

/** An item was let go in a new place: it now stands right after `beside`, or right before it. */
export interface ReorderMove {
  item: HTMLElement
  beside: HTMLElement
  after: boolean
}

export interface ReorderOptions {
  /** The item a press on `target` would move; null for none. */
  itemAt: (target: Element) => HTMLElement | null
  /** The items it may change places with, itself among them, in the order they stand in: one column. */
  among: (item: HTMLElement) => Iterable<HTMLElement>
  /** State set here is on the page before the item settles. */
  onReorder: (move: ReorderMove) => void
  /** The part of an item the hand takes, when that is not all of it: the heading of a group. */
  pictureOf?: (item: HTMLElement) => HTMLElement | null
  /** What a group holds under that heading: it folds away in the whole list while a group is in the hand. */
  bodyOf?: (item: HTMLElement) => HTMLElement | null
  /**
   * What else in the window takes an item. With it the item leaves its column, and one that has no
   * other to change places with can be dragged too.
   */
  elsewhere?: {
    /** Whether something takes the item where it is held now. */
    onMove: (over: DragOver<HTMLElement[]>) => boolean
    /** Let go where `onMove` was last told, and said yes. */
    onDrop: (item: HTMLElement) => void
    /** What the item is seen to go into then. */
    into?: () => Element | null
    onEnd?: () => void
  }
}

/** The most, in px, that headings which stick to the top of a list cover of it. */
const STUCK = 96

/**
 * Puts the items of a list in order by hand, without a grip: a press that moves takes the item, the
 * others make room, and a drop outside the list leaves it where it was. Spread `props` on the
 * element round the list, or round several: an item keeps to those `among` names.
 *
 * It is `useDrag` with a `DragRoom`, for one column. A list that is there to be sorted, with a grip
 * and keys on every row, is a `SortableList`.
 */
export function useReorder(options: ReorderOptions): DragHandlers {
  const { itemAt, among, onReorder, pictureOf, bodyOf, elsewhere } = options
  const room = React.useRef<DragRoom | null>(null)
  const fold = React.useRef<DragFold | null>(null)
  const dropped = React.useRef(false)
  const taken = React.useRef(false)
  const moved = React.useRef(false)
  /** Whether the list is one of groups, and one of them is open. */
  const headed = (item: HTMLElement) =>
    !!bodyOf && [...item.parentElement!.children].some((other) => bodyOf(other as HTMLElement) !== null)
  /** The list stands in the new order by itself now. */
  const settle = () => {
    if (!dropped.current) return
    dropped.current = false
    room.current?.close(false)
    room.current = null
  }
  // As the new order goes in: a list that glides measures its items before it and after it.
  React.useInsertionEffect(settle)
  return useDrag<HTMLElement[]>({
    axis: elsewhere ? undefined : "y",
    sourceAt: (target): DragSource<HTMLElement[]> | null => {
      const element = itemAt(target)
      const item = element ? [...among(element)] : []
      if (!element || !(item.length > 1 || elsewhere)) return null
      const picture = pictureOf?.(element)
      return { element, item, picture, place: headed(element) ? picture : null }
    },
    onStart: ({ element, item }) => {
      const head = pictureOf?.(element)
      if (head && headed(element)) fold.current = new DragFold(element, head, bodyOf!)
      room.current = new DragRoom(element.parentElement!, item, element)
    },
    onMove: (over) => {
      room.current!.open(room.current!.below(over.x, over.y))
      taken.current = elsewhere?.onMove(over) ?? false
    },
    // Past its own first and last it has no place to go to. What sticks to the top covers some rows.
    scrolls: (box, step) => {
      const { top, bottom } = room.current!.ends
      return step > 0 ? bottom > box.bottom : top < box.top + STUCK
    },
    goesInto: () => (taken.current ? elsewhere?.into?.() : null),
    onDrop: ({ element, item }) => {
      const { index, home } = room.current!
      if (taken.current) {
        const into = elsewhere!.into?.()
        elsewhere!.onDrop(element)
        return into ? () => ({ into }) : undefined
      }
      if (index === home) return
      const others = item.filter((other) => other !== element)
      dropped.current = moved.current = true
      onReorder({ item: element, beside: others[Math.max(0, index - 1)]!, after: index > 0 })
      return () => {
        settle()
        return pictureOf?.(element) ?? element
      }
    },
    onEnd: () => {
      room.current?.close()
      fold.current?.end(moved.current)
      fold.current = null
      moved.current = false
      room.current = null
      taken.current = false
      elsewhere?.onEnd?.()
    },
  })
}
