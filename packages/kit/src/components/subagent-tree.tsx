"use client"

import * as React from "react"
import { CircleStopIcon, CircleXIcon, Loader2Icon } from "lucide-react"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import { StatusIcon } from "./status"
import { SubagentChipName, SubagentChipTag } from "./subagent-chip"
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
 * The width of the widest status in a tree (its mark, the gap and its word, as laid out whole),
 * in px; 0 when no row shows one.
 */
function widestStatus(root: HTMLElement) {
  let widest = 0
  const range = document.createRange()
  for (const status of root.querySelectorAll<HTMLElement>("[data-slot=subagent-tree-status]")) {
    if (status.closest("[data-slot=subagent-tree]") !== root) continue
    const parts = [...status.children].filter((el) => !el.classList.contains("sr-only"))
    if (parts.length === 0) continue
    const gap = Number.parseFloat(getComputedStyle(status).columnGap) || 0
    let width = gap * (parts.length - 1)
    for (const part of parts) {
      // The word is measured as its text lays out, so a word already cut still counts whole.
      if (part.getAttribute("data-slot") === "subagent-tree-status-label" && "getBoundingClientRect" in range) {
        range.selectNodeContents(part)
        width += range.getBoundingClientRect().width
      } else width += part.getBoundingClientRect().width
    }
    widest = Math.max(widest, width)
  }
  return Math.ceil(widest)
}

/**
 * Every agent of a run and who spawned whom, as a keyboard tree (Tree underneath: one tab stop,
 * arrows to walk, Enter to select). Selecting a row is the drill-in: open that agent's own
 * transcript in `onValueChange`. Its name is "Agents" unless you give it one. The status column
 * is as wide as the widest status the tree shows (measured into `--subagent-status-width`), so a
 * tree whose longest word is "Running" leaves no room for "1 waiting".
 */
function SubagentTree({ className, ref, ...props }: React.ComponentProps<typeof Tree>) {
  const t = useKitStrings()
  const rootRef = React.useRef<HTMLUListElement>(null)
  const composedRef = useComposedRefs(rootRef, ref)
  React.useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    let frame = 0
    const measure = () => {
      frame = 0
      const width = widestStatus(root)
      root.style.setProperty("--subagent-status-width", `${width}px`)
      root.toggleAttribute("data-statusless", width === 0)
    }
    measure()
    // A row opening or closing, a status changing, the words changing language, the face loading.
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new MutationObserver(later)
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-status", "aria-expanded"],
    })
    document.fonts?.ready.then(later)
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <Tree
      ref={composedRef}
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
 * then the status at the end, as a mark and a word: a spinner and "Running", Status's hourglass
 * and "Waiting" while an approval waits, a mark and a word when it failed or was stopped, nothing
 * when it is done. The status is a column of one width on every row (empty when done), so the
 * figures before it share one right edge at any width. When the row is short of room the tag goes
 * first (whole), then the name truncates; the figures and the status never give way.
 * `statusLabel` replaces the word, for a parent that says how many wait under it
 * ("1 waiting").
 */
function SubagentTreeRow({
  className,
  children,
  statusLabel,
  ...props
}: React.ComponentProps<typeof TreeItemLabel> & { statusLabel?: React.ReactNode }) {
  const t = useKitStrings()
  const status = React.useContext(SubagentTreeItemContext)
  const word = {
    running: t.statusRunning,
    waiting: t.statusPending,
    error: t.statusError,
    stopped: t.statusStopped,
    done: undefined,
  }[status]
  // The name and the tag after it share one line that gives way, the tag first.
  const items = React.Children.toArray(children)
  const isName = (c: React.ReactNode) =>
    React.isValidElement(c) && (c.type === SubagentChipName || c.type === SubagentChipTag)
  const first = items.findIndex(isName)
  let last = first
  while (last >= 0 && last + 1 < items.length && isName(items[last + 1])) last++
  const body =
    first < 0
      ? items
      : [
          ...items.slice(0, first),
          <span key="subagent-tree-name" data-slot="subagent-tree-name" className="pk-subagent-tree-name flex">
            {items.slice(first, last + 1)}
          </span>,
          ...items.slice(last + 1),
        ]
  return (
    <TreeItemLabel data-slot="subagent-tree-row" className={cn("pk-subagent-tree-row", className)} {...props}>
      {body}
      <span data-slot="subagent-tree-status" className="pk-subagent-tree-status flex shrink-0 items-center">
        <span className="sr-only">, </span>
        {status === "running" && <Loader2Icon aria-hidden="true" className="animate-spin" />}
        {status === "error" && <CircleXIcon aria-hidden="true" className="text-destructive" />}
        {status === "stopped" && <CircleStopIcon aria-hidden="true" />}
        {status === "waiting" && <StatusIcon status="pending" />}
        {status === "done" ? (
          <span className="sr-only">{t.statusSuccess}</span>
        ) : (
          <span data-slot="subagent-tree-status-label" className="min-w-0 truncate">{statusLabel ?? word}</span>
        )}
      </span>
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
