"use client"

import * as React from "react"
import { ChevronRightIcon } from "lucide-react"
import { useControllableState } from "../lib/controlled"
import { useOpenAfterMount, usePresence } from "../lib/presence"
import { cn } from "../lib/utils"

interface TreeContextValue {
  selected: string | null
  select: (value: string) => void
  isExpanded: (value: string) => boolean
  setExpanded: (value: string, open: boolean) => void
  active: string | null
  setActive: (value: string) => void
  /** Off: every group is open for good, with no chevrons. */
  foldable: boolean
  /** Whether the tree has painted: a group mounted after that (children that loaded) grows in. */
  painted: React.RefObject<boolean>
}

const TreeContext = React.createContext<TreeContextValue | null>(null)

interface TreeItemContextValue {
  value: string
  depth: number
  branch: boolean
  expanded: boolean
  disabled: boolean
}

const TreeItemContext = React.createContext<TreeItemContextValue | null>(null)
const DepthContext = React.createContext(0)

function useTree() {
  const ctx = React.useContext(TreeContext)
  if (!ctx) throw new Error("Tree parts must be used inside <Tree>.")
  return ctx
}

const ITEM = '[role="treeitem"]'

/** The tree items on screen, in order (collapsed groups are not rendered; a closing one is skipped). */
function visibleItems(tree: HTMLElement) {
  return Array.from(tree.querySelectorAll<HTMLElement>(ITEM)).filter((el) => !el.closest('[data-slot="tree-group"][data-closing]'))
}

// A hierarchy people walk with the keyboard, such as a file tree: the WAI-ARIA tree pattern with
// one tab stop. Up and Down move between visible items, Right opens a branch or moves into it,
// Left closes it or moves to its parent, Home and End jump to the ends, `*` opens every sibling,
// typing a letter moves to the next item that starts with it, and Enter or Space selects (and
// opens or closes a branch).
/** A keyboard-walked hierarchy such as a file tree (WAI-ARIA tree, one tab stop). */
function Tree({
  value: valueProp,
  defaultValue = null,
  onValueChange,
  expanded: expandedProp,
  defaultExpanded = [],
  onExpandedChange,
  foldable = true,
  className,
  onKeyDown,
  ref,
  ...props
}: Omit<React.ComponentProps<"ul">, "defaultValue"> & {
  /** The selected item's value. */
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string) => void
  /** The values of the open branches. */
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (expanded: string[]) => void
  /**
   * `false` for a tree that is always open: no chevrons and no room for them, and a press on a
   * parent only selects it.
   */
  foldable?: boolean
}) {
  const [selected, setSelected] = useControllableState(valueProp, defaultValue)
  const [expanded, setExpandedState] = useControllableState(expandedProp, defaultExpanded)
  const [active, setActive] = React.useState<string | null>(null)
  const rootRef = React.useRef<HTMLUListElement>(null)
  const typeahead = React.useRef({ text: "", at: 0 })
  const painted = React.useRef(false)
  React.useEffect(() => {
    painted.current = true
  }, [])

  const expandedSet = React.useMemo(() => new Set(expanded), [expanded])
  const select = React.useCallback(
    (value: string) => {
      setSelected(value)
      onValueChange?.(value)
    },
    [setSelected, onValueChange]
  )
  const setExpanded = React.useCallback(
    (value: string, open: boolean) => {
      if (expandedSet.has(value) === open) return
      const next = open ? [...expanded, value] : expanded.filter((v) => v !== value)
      setExpandedState(next)
      onExpandedChange?.(next)
    },
    [expanded, expandedSet, setExpandedState, onExpandedChange]
  )

  // The one tab stop: the focused item, else the selected one, else the first.
  React.useLayoutEffect(() => {
    const tree = rootRef.current
    if (!tree) return
    const items = visibleItems(tree)
    const values = items.map((el) => el.dataset.value)
    if (active != null && values.includes(active)) return
    const fallback = selected != null && values.includes(selected) ? selected : values[0]
    if (fallback != null && fallback !== active) setActive(fallback)
  })

  const ctx = React.useMemo<TreeContextValue>(
    () => ({
      selected,
      select,
      isExpanded: (v) => expandedSet.has(v),
      setExpanded,
      active,
      setActive,
      foldable,
      painted,
    }),
    [selected, select, expandedSet, setExpanded, active, foldable]
  )

  function focusItem(el: HTMLElement | undefined) {
    if (!el) return
    setActive(el.dataset.value ?? null)
    el.focus()
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    onKeyDown?.(event)
    if (event.defaultPrevented) return
    const tree = rootRef.current
    const current = (event.target as HTMLElement).closest<HTMLElement>(ITEM)
    if (!tree || !current || current.closest('[role="tree"]') !== tree) return
    if (event.target !== current) return // keys inside a control in the row are the control's
    const items = visibleItems(tree)
    const index = items.indexOf(current)
    const value = current.dataset.value!
    const branch = current.hasAttribute("aria-expanded")
    const open = current.getAttribute("aria-expanded") === "true"
    const disabled = current.getAttribute("aria-disabled") === "true"
    const rtl = getComputedStyle(tree).direction === "rtl"
    const key =
      rtl && event.key === "ArrowLeft" ? "ArrowRight" : rtl && event.key === "ArrowRight" ? "ArrowLeft" : event.key
    let handled = true
    switch (key) {
      case "ArrowDown":
        focusItem(items[index + 1])
        break
      case "ArrowUp":
        focusItem(items[index - 1])
        break
      case "Home":
        focusItem(items[0])
        break
      case "End":
        focusItem(items[items.length - 1])
        break
      case "ArrowRight":
        if (branch && !open && !disabled) setExpanded(value, true)
        else if (branch && open) {
          const child = current.querySelector<HTMLElement>(`:scope > [role="group"] > ${ITEM}`)
          focusItem(child ?? undefined)
        }
        break
      case "ArrowLeft":
        if (branch && open) setExpanded(value, false)
        else focusItem(current.parentElement?.closest<HTMLElement>(ITEM) ?? undefined)
        break
      case "Enter":
      case " ":
        if (disabled) break
        select(value)
        if (branch) setExpanded(value, !open)
        break
      case "*": {
        const siblings = Array.from(current.parentElement?.children ?? []).filter(
          (el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute("aria-expanded")
        )
        const next = new Set(expanded)
        for (const el of siblings) if (el.getAttribute("aria-disabled") !== "true") next.add(el.dataset.value!)
        const list = Array.from(next)
        setExpandedState(list)
        onExpandedChange?.(list)
        break
      }
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.trim()) {
          const t = typeahead.current
          const now = Date.now()
          t.text = now - t.at < 500 ? t.text + event.key.toLowerCase() : event.key.toLowerCase()
          t.at = now
          // A row that holds more than its name (an avatar, a status) marks the name.
          const label = (el: HTMLElement) => {
            const row = el.querySelector(":scope > [data-tree-row]")
            return (row?.querySelector("[data-tree-name]") ?? row)?.textContent?.trim().toLowerCase() ?? ""
          }
          const ordered = [...items.slice(index + (t.text.length > 1 ? 0 : 1)), ...items.slice(0, index + 1)]
          focusItem(ordered.find((el) => label(el).startsWith(t.text)))
        } else handled = false
    }
    if (handled) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <TreeContext.Provider value={ctx}>
      <DepthContext.Provider value={0}>
        <ul
          ref={(node) => {
            rootRef.current = node
            if (typeof ref === "function") ref(node)
            else if (ref) ref.current = node
          }}
          role="tree"
          data-slot="tree"
          className={cn("pk-tree flex flex-col", className)}
          onKeyDown={handleKeyDown}
          {...props}
        />
      </DepthContext.Provider>
    </TreeContext.Provider>
  )
}

function isGroup(node: React.ReactNode): boolean {
  if (!React.isValidElement(node)) return false
  if (node.type === TreeGroup) return true
  return (
    node.type === React.Fragment &&
    React.Children.toArray((node.props as { children?: React.ReactNode }).children).some(isGroup)
  )
}

/**
 * One item. It is the `treeitem` and holds its row (`TreeItemLabel`) and, for a branch, its
 * children (`TreeGroup`). An item with a `TreeGroup` is a branch; pass `branch` for one whose
 * children load when it opens, so it has a chevron while it is still empty.
 */
function TreeItem({
  value,
  disabled = false,
  branch,
  className,
  onFocus,
  ...props
}: React.ComponentProps<"li"> & {
  /** Identifies the item in `value` and `expanded`. */
  value: string
  disabled?: boolean
  /** A branch even before it has a `TreeGroup` (children that load when it opens). */
  branch?: boolean
}) {
  const tree = useTree()
  const depth = React.useContext(DepthContext)
  const isBranch = tree.foldable && (branch ?? React.Children.toArray(props.children).some(isGroup))
  const expanded = isBranch && tree.isExpanded(value)
  const selected = tree.selected === value
  const item = React.useMemo(
    () => ({ value, depth, branch: isBranch, expanded, disabled }),
    [value, depth, isBranch, expanded, disabled]
  )
  return (
    <TreeItemContext.Provider value={item}>
      <li
        role="treeitem"
        data-slot="tree-item"
        data-value={value}
        data-selected={selected ? "" : undefined}
        data-disabled={disabled ? "" : undefined}
        aria-selected={selected}
        aria-expanded={isBranch ? expanded : undefined}
        aria-disabled={disabled || undefined}
        tabIndex={tree.active === value ? 0 : -1}
        className={cn("pk-tree-item group/tree-item outline-none", className)}
        onFocus={(event) => {
          onFocus?.(event)
          if (event.target === event.currentTarget) tree.setActive(value)
        }}
        {...props}
      />
    </TreeItemContext.Provider>
  )
}

/**
 * The item's row: what is drawn and clicked. A click selects the item and opens or closes a
 * branch. A branch draws a chevron at its start; a leaf keeps the same space, so names line up.
 * `marked` keeps the fill it has under the pointer, for the row whose menu is open.
 */
function TreeItemLabel({
  dropTarget,
  marked,
  className,
  children,
  onClick,
  style,
  ...props
}: React.ComponentProps<"div"> & { dropTarget?: boolean; marked?: boolean }) {
  const tree = useTree()
  const item = React.useContext(TreeItemContext)
  if (!item) throw new Error("TreeItemLabel must be used inside <TreeItem>.")
  return (
    <div
      data-slot="tree-item-label"
      data-tree-row=""
      data-drop-target={dropTarget ? "" : undefined}
      className={cn("pk-tree-item-label flex min-w-0 items-center", marked && "bg-muted", className)}
      style={{ "--tree-depth": item.depth, ...style } as React.CSSProperties}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented || item.disabled) return
        tree.select(item.value)
        tree.setActive(item.value)
        if (item.branch) tree.setExpanded(item.value, !item.expanded)
      }}
      {...props}
    >
      {tree.foldable && (
        <span data-slot="tree-item-indicator" aria-hidden="true" className="pk-tree-item-indicator flex shrink-0 items-center justify-center">
          {item.branch ? <ChevronRightIcon className="size-3.5" /> : null}
        </span>
      )}
      {children}
    </div>
  )
}

// A branch's children, shown while the branch is open (or while `open`, for children that arrive
// later, such as a listing that loads). They grow to their height as they fade in, and when the
// branch closes they fold and fade out before they unmount (DESIGN.md §Motion: height on
// spatial.default and opacity on effects.default in, the fast pair out; under reduced motion they
// only fade). While they leave they are inert, so the keyboard walk already skips them.
/** A branch's children: they grow in when it opens and fold away when it closes. */
function TreeGroup(
  allProps: React.ComponentProps<"ul"> & {
    /** Overrides the branch's open state (children still loading). */
    open?: boolean
  }
) {
  const { open: openProp, className, ref, ...props } = allProps
  const tree = React.useContext(TreeContext)
  const item = React.useContext(TreeItemContext)
  const depth = React.useContext(DepthContext)
  const requested = openProp ?? (item && tree?.foldable !== false ? item.expanded : true)
  // A group that mounts open after the tree painted (children that just loaded) opens a moment
  // after it mounts, so it grows in like any other; groups there on load draw settled.
  const [late] = React.useState(() => tree?.painted.current ?? false)
  const deferred = useOpenAfterMount(requested)
  const open = late ? deferred === true : requested
  const groupRef = React.useRef<HTMLUListElement>(null)
  const mounted = usePresence(groupRef, open, { height: true })
  if (!mounted) return null
  return (
    <DepthContext.Provider value={depth + 1}>
      <ul
        ref={(node) => {
          groupRef.current = node
          if (typeof ref === "function") ref(node)
          else if (ref) ref.current = node
        }}
        role="group"
        data-slot="tree-group"
        data-closing={open ? undefined : ""}
        inert={!open || undefined}
        className={cn("pk-tree-group flex flex-col", className)}
        {...props}
      />
    </DepthContext.Provider>
  )
}

export { Tree, TreeItem, TreeItemLabel, TreeGroup }
