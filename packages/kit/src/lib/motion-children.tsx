"use client"

import * as React from "react"

import { MotionItem, MotionList } from "../components/motion-list"

/**
 * Wraps each child in a `MotionItem` (keyed by the child's key) inside a `MotionList`: for the
 * kit's own groups (AttachmentGroup, Suggestions, PlanSteps), whose children are the person's.
 */
function MotionChildren({
  children,
  itemClassName,
  wrap = true,
}: {
  children?: React.ReactNode
  itemClassName?: string
  // `false` animates each child as itself (its element becomes the motion item) instead of
  // wrapping it in a `div`: for list rows (`<li>`) that must stay the list's direct children.
  wrap?: boolean
}) {
  return (
    <MotionList>
      {React.Children.map(children, (child) =>
        React.isValidElement(child) ? (
          wrap ? (
            <MotionItem key={child.key ?? undefined} className={itemClassName}>
              {child}
            </MotionItem>
          ) : (
            <MotionItem
              key={child.key ?? undefined}
              className={itemClassName}
              render={child as React.ReactElement<Record<string, unknown>>}
            />
          )
        ) : (
          child
        )
      )}
    </MotionList>
  )
}

export { MotionChildren }
