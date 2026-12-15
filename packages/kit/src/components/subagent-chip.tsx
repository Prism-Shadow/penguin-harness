"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { CircleXIcon, Loader2Icon } from "lucide-react"
import { StatusIcon } from "./status"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"

type SubagentChipStatus = "running" | "waiting" | "done" | "error"

/**
 * What a spawned subagent leaves in the parent's transcript: one full-width row with the
 * agent's avatar, its name, a short id telling two runs apart, and its status. Pressing it
 * opens the child (a button by default; `render={<a href="…" />}` for a link). The status shows
 * at the row's end as a mark and a word (nothing once it is done). While an approval waits
 * anywhere under the child, `status="waiting"` shows Status's hourglass and "Waiting", so the
 * approval stays findable with the child closed. In a chip under 22rem the description takes its own
 * line under the name, so what the child is doing is never cut to a stub. A `SubagentChipMeta`
 * child (a duration, a cost) is drawn at the row's end, just before the status.
 */
function SubagentChip({
  status = "done",
  className,
  children,
  render,
  ...props
}: useRender.ComponentProps<"button"> & { status?: SubagentChipStatus }) {
  const t = useKitStrings()
  const body: React.ReactNode[] = []
  const meta: React.ReactNode[] = []
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type === SubagentChipMeta) meta.push(child)
    else body.push(child)
  })
  const label =
    status === "running"
      ? t.statusRunning
      : status === "waiting"
        ? t.statusPending
        : status === "error"
          ? t.statusError
          : undefined
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: render ? undefined : "button",
        className: cn(
          "pk-subagent-chip group/subagent-chip flex w-full min-w-0 items-center text-left outline-none",
          className
        ),
        children: (
          <span data-slot="subagent-chip-body" className="pk-subagent-chip-body flex w-full min-w-0 items-center">
            {body}
            <span className="min-w-0 flex-1" />
            {meta}
            {label && (
              <span data-slot="subagent-chip-status" className="pk-subagent-chip-status flex shrink-0 items-center">
                {status === "running" && <Loader2Icon aria-hidden="true" className="animate-spin" />}
                {status === "error" && <CircleXIcon aria-hidden="true" className="text-destructive" />}
                {status === "waiting" && <StatusIcon status="pending" />}
                {label}
              </span>
            )}
          </span>
        ),
      },
      props
    ),
    state: { slot: "subagent-chip", status },
  })
}

/**
 * The agent's mark: its `<AgentAvatar id={…} size="sm" />` (the generated penguin, or its
 * picture), drawn at 20px on a rounded square. A Lucide glyph belongs here only for a row that is
 * not an agent (a tool, a step); never a letter taken from the name. Decorative; the name carries
 * it.
 */
function SubagentChipAvatar({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="subagent-chip-avatar"
      aria-hidden="true"
      className={cn("pk-subagent-chip-avatar flex shrink-0 items-center justify-center overflow-hidden", className)}
      {...props}
    />
  )
}

/** The agent's name: one line, cut with an ellipsis and a title when it does not fit. */
function SubagentChipName({ className, ref, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="subagent-chip-name"
      className={cn("pk-subagent-chip-name min-w-0 truncate", className)}
      {...props}
    />
  )
}

/** A short id after the name (the child session's), in the code face. */
function SubagentChipTag({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="subagent-chip-tag"
      className={cn("pk-subagent-chip-tag shrink-0 font-mono", className)}
      {...props}
    />
  )
}

/**
 * A short line of what the child is doing now, muted and cut to the row. In a chip under 22rem it
 * moves under the name, aligned with it.
 */
function SubagentChipDescription({ className, ref, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="subagent-chip-description"
      className={cn("pk-subagent-chip-description min-w-0 truncate", className)}
      {...props}
    />
  )
}

/**
 * Figures at the chip's end, before the status: how long the child ran, what it cost. Tabular and
 * never cut; put it anywhere among the chip's children.
 */
function SubagentChipMeta({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="subagent-chip-meta"
      className={cn("pk-subagent-chip-meta shrink-0 whitespace-nowrap tabular-nums", className)}
      {...props}
    />
  )
}

export {
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
  SubagentChipDescription,
  SubagentChipMeta,
  type SubagentChipStatus,
}
