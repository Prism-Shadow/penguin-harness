"use client"

import * as React from "react"

import { MotionItem, MotionList } from "../components/motion-list"

/**
 * Wraps each child in a `MotionItem` (keyed by the child's key) inside a `MotionList`: for the
 * kit's own groups (AttachmentGroup, Suggestions, PlanSteps), whose children are the person's.
 */
function MotionChildren({ children, itemClassName }: { children?: React.ReactNode; itemClassName?: string }) {
  return (
    <MotionList>
      {React.Children.map(children, (child) =>
        React.isValidElement(child) ? (
          <MotionItem key={child.key ?? undefined} className={itemClassName}>
            {child}
          </MotionItem>
        ) : (
          child
        )
      )}
    </MotionList>
  )
}

export { MotionChildren }
