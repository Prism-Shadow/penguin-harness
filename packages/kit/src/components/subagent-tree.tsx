"use client"

import * as React from "react"
import { CircleStopIcon, CircleXIcon, Loader2Icon } from "lucide-react"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import { StatusIcon } from "./status"
import { Tree, TreeItem, TreeItemLabel } from "./tree"

type SubagentStatus = "running" | "waiting" | "done" | "error" | "stopped"

/** How much each status needs the person: the higher one wins a rollup. */
const URGENCY: Record<SubagentStatus, number> = { done: 0, stopped: 1, running: 2, error: 3, waiting: 4 }

/**
 * A parent's status from its own and its children's: waiting if anything under it waits for an
 * approval, else failed if anything failed, else running if anything runs, else stopped or done.
 * So an approval deep in the tree shows on every collapsed row above it.
 */
function rollupSubagentStatus(statuses: SubagentStatus[]): SubagentStatus {
  return statuses.reduce<SubagentStatus>((top, s) => (URGENCY[s] > URGENCY[top] ? s : top), "done")
}

/**
 * Every agent of a run and who spawned whom, as a keyboard tree (Tree underneath: one tab stop,
 * arrows to walk, Enter to select). Selecting a row is the drill-in: open that agent's own
 * transcript in `onValueChange`. Its name is "Agents" unless you give it one.
 */
function SubagentTree({ className, ...props }: React.ComponentProps<typeof Tree>) {
  const t = useKitStrings()
  return (
    <Tree
      data-slot="subagent-tree"
      aria-label={props["aria-labelledby"] ? undefined : t.subagents}
      className={cn("pk-subagent-tree", className)}
      {...props}
    />
  )
}

const SubagentTreeItemContext = React.createContext<SubagentStatus>("done")

/**
 * One agent. `status` is the row's own mark; for a parent, pass the rollup of its subtree
 * (`rollupSubagentStatus`), so a collapsed row still says an approval waits under it.
 */
function SubagentTreeItem({
  status = "done",
  ...props
}: React.ComponentProps<typeof TreeItem> & { status?: SubagentStatus }) {
  return (
    <SubagentTreeItemContext.Provider value={status}>
      <TreeItem data-status={status} {...props} />
    </SubagentTreeItemContext.Provider>
  )
}

/**
 * The agent's row: SubagentChip's parts (avatar, name, tag, description), then `SubagentTreeMeta`,
 * then the status mark at the end: a spinner while it runs, Status's hourglass while an approval
 * waits (a shape, not only a color), a mark when it failed or was stopped, nothing when it is
 * done. The status is read out after the name.
 */
function SubagentTreeRow({ className, children, ...props }: React.ComponentProps<typeof TreeItemLabel>) {
  const t = useKitStrings()
  const status = React.useContext(SubagentTreeItemContext)
  const label = {
    running: t.toolRunning,
    waiting: t.toolAwaitingApproval,
    error: t.toolError,
    stopped: t.statusStopped,
    done: t.toolCompleted,
  }[status]
  return (
    <TreeItemLabel data-slot="subagent-tree-row" className={cn("pk-subagent-tree-row", className)} {...props}>
      {children}
      <span data-slot="subagent-tree-status" className="pk-subagent-tree-status flex shrink-0 items-center justify-center">
        {status === "running" && <Loader2Icon aria-hidden="true" className="animate-spin" />}
        {status === "error" && <CircleXIcon aria-hidden="true" className="text-destructive" />}
        {status === "stopped" && <CircleStopIcon aria-hidden="true" />}
        {status === "waiting" && <StatusIcon status="pending" />}
      </span>
      <span className="sr-only">, {label}</span>
    </TreeItemLabel>
  )
}

/** Figures at the row's end, just before the status: tokens, cost, time. Tabular, muted. */
function SubagentTreeMeta({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="subagent-tree-meta"
      className={cn("pk-subagent-tree-meta shrink-0 tabular-nums", className)}
      {...props}
    />
  )
}

export {
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeRow,
  SubagentTreeMeta,
  rollupSubagentStatus,
  type SubagentStatus,
}
