"use client"

import { CheckIcon, SearchIcon } from "lucide-react"
import * as React from "react"
import { Command as CommandPrimitive, useCommandState } from "cmdk"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./dialog"
import {
  InputGroup,
  InputGroupAddon,
} from "./input-group"

/**
 * CommandEmpty's text, handed to the root's status region. A live region inserted already
 * filled is often not announced (VoiceOver with Safari in particular), and cmdk mounts the empty
 * state only when nothing matches, so the root keeps an always-present, visually hidden region
 * and fills it with CommandEmpty's children while the list is empty.
 */
type CommandEmptyStore = {
  get: () => string | undefined
  set: (text: string | undefined) => void
  subscribe: (fn: () => void) => () => void
}

const CommandEmptyTextContext = React.createContext<
  ((text: string | undefined) => void) | null
>(null)

function CommandStatus({ store }: { store: CommandEmptyStore }) {
  const empty = useCommandState((state) => state.filtered.count === 0)
  const text = React.useSyncExternalStore(store.subscribe, store.get, store.get)
  return (
    <div role="status" aria-live="polite" data-slot="command-status" className="sr-only">
      {empty ? text : null}
    </div>
  )
}

/** `variant="plain"` is for a panel that has a surface of its own, such as a floating Card. */
function Command({
  className,
  children,
  variant = "default",
  ...props
}: React.ComponentProps<typeof CommandPrimitive> & { variant?: "default" | "plain" }) {
  const storeRef = React.useRef<CommandEmptyStore | null>(null)
  if (!storeRef.current) {
    let text: string | undefined
    const listeners = new Set<() => void>()
    storeRef.current = {
      get: () => text,
      set: (next) => {
        if (next === text) return
        text = next
        for (const fn of listeners) fn()
      },
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    }
  }
  const store = storeRef.current
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "pk-command flex size-full flex-col overflow-hidden",
        variant === "plain" && "pk-command-variant-plain",
        className
      )}
      {...props}
    >
      <CommandEmptyTextContext.Provider value={store.set}>
        {children}
      </CommandEmptyTextContext.Provider>
      <CommandStatus store={store} />
    </CommandPrimitive>
  )
}

/** True when `children` already holds a `<Command>` root at the top level (fragments unwrapped). */
function hasCommandRoot(children: React.ReactNode): boolean {
  return React.Children.toArray(children).some((child) => {
    if (!React.isValidElement(child)) return false
    if (child.type === Command || child.type === CommandPrimitive) return true
    if (child.type === React.Fragment) {
      return hasCommandRoot((child.props as { children?: React.ReactNode }).children)
    }
    return false
  })
}

const searchField = () =>
  document.querySelector<HTMLElement>("[data-slot=dialog-content][data-variant=search] [cmdk-input]")

/**
 * A command palette in a dialog. Put `CommandInput` and `CommandList` straight inside it, as in
 * shadcn/ui: it renders its own `<Command>` root. A `<Command>` child (to pass `filter`, `value`
 * or `loop`) is used as the root instead, so both forms work.
 *
 * `variant="search"` is a search overlay (an app's search palette): wide, its top edge pinned near
 * the top of the window, its field a plain row over a hairline instead of a well. The page behind is dimmed, as behind any dialog, never blurred.
 */
function CommandDialog({
  title,
  description,
  children,
  className,
  showCloseButton = false,
  variant,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, "children"> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  variant?: "default" | "search"
  children: React.ReactNode
}) {
  const t = useKitStrings()
  return (
    <Dialog {...props}>
      <DialogContent
        tabIndex={-1}
        className={cn(
          "pk-command-dialog overflow-hidden p-0",
          variant !== "search" && "top-1/3 translate-y-0",
          className
        )}
        showCloseButton={showCloseButton}
        data-variant={variant}
        placement={variant === "search" ? "top" : "center"}
        // A search overlay opens on its field, without walking the panel for the first control.
        {...(variant === "search" ? { initialFocus: searchField } : {})}
      >
        {/* Inside the popup, so a closed palette puts no heading in the page. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{title ?? t.commandPalette}</DialogTitle>
          <DialogDescription>{description ?? t.commandPaletteDescription}</DialogDescription>
        </DialogHeader>
        {hasCommandRoot(children) ? children : <Command>{children}</Command>}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input-wrapper" className="pk-command-input-wrapper">
      <InputGroup className="pk-command-input-group">
        <CommandPrimitive.Input
          data-slot="command-input"
          className={cn(
            "pk-command-input outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
            className
          )}
          {...props}
        />
        <InputGroupAddon>
          <SearchIcon className="pk-command-input-icon" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

function CommandList({
  className,
  ref,
  label,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  // cmdk names the listbox from `label` (default "Suggestions") and writes it after the props, so
  // a plain `aria-label` would be overwritten. Either prop names the list.
  const listLabel = label ?? ariaLabel
  // A listbox must own at least one option. When nothing matches, cmdk still renders
  // role="listbox" (after the props, so it cannot be overridden), leaving an empty, invalid
  // listbox. While empty, the role is taken off the element, so the list is a plain container and
  // CommandEmpty's text reads as text; it comes back as soon as an item matches.
  const empty = useCommandState((state) => state.filtered.count === 0)
  const listRef = React.useRef<HTMLDivElement | null>(null)
  React.useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    if (empty) el.removeAttribute("role")
    else el.setAttribute("role", "listbox")
  }, [empty])
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  return (
    <CommandPrimitive.List
      ref={setRef}
      label={listLabel}
      data-slot="command-list"
      data-empty={empty || undefined}
      className={cn(
        "pk-command-list overflow-x-hidden overflow-y-auto",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  // The visible text keeps cmdk's role="presentation"; screen readers hear it from the root's
  // status region (see CommandStatus), which exists before the text arrives. Without a Command
  // root (a bare cmdk root), nothing is announced, as in cmdk. The region gets the rendered
  // element's text, never its nodes: a "Create …" button inside the empty state would otherwise
  // be duplicated there, as a second, invisible tab stop with the same id.
  const setEmptyText = React.useContext(CommandEmptyTextContext)
  const element = React.useRef<HTMLDivElement | null>(null)
  const announce = React.useCallback(() => {
    const text = element.current?.textContent?.replace(/\s+/g, " ").trim()
    setEmptyText?.(text || undefined)
  }, [setEmptyText])
  // cmdk mounts the element only while nothing matches, so read it whenever it attaches.
  const setElement = React.useCallback(
    (node: HTMLDivElement | null) => {
      element.current = node
      if (node) announce()
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [announce, ref]
  )
  // New children while it is shown: read the text again.
  React.useLayoutEffect(() => {
    if (element.current) announce()
  }, [announce, children])
  React.useEffect(() => () => setEmptyText?.(undefined), [setEmptyText])
  return (
    <CommandPrimitive.Empty
      ref={setElement}
      data-slot="command-empty"
      className={cn("pk-command-empty", className)}
      {...props}
    >
      {children}
    </CommandPrimitive.Empty>
  )
}

/**
 * cmdk scrolls the selected item into view whenever the selection changes, including when it
 * picks the first item on mount. `block: "nearest"` scrolls every ancestor, so a command menu
 * below the fold dragged the page down to itself on load. Scrolling is only for someone moving
 * through the list, so it waits until focus is inside the menu, or inside the message box whose
 * text drives it (a "/" list).
 */
function scrollOnlyWhenFocused(el: HTMLElement | null) {
  if (!el) return
  el.scrollIntoView = (arg?: boolean | ScrollIntoViewOptions) => {
    const root = el.closest("[cmdk-root]")
    const keys = root?.closest('[data-slot="prompt-input"]') ?? root
    if (keys && !keys.contains(document.activeElement)) return
    Element.prototype.scrollIntoView.call(el, arg)
  }
}

function mergeRefs<T>(own: (node: T | null) => void, ref: React.Ref<T> | undefined) {
  return (node: T | null) => {
    own(node)
    if (typeof ref === "function") ref(node)
    else if (ref) (ref as React.RefObject<T | null>).current = node
  }
}

function CommandGroup({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  const setRef = React.useMemo(
    () =>
      mergeRefs<HTMLDivElement>(
        (node) => scrollOnlyWhenFocused(node?.querySelector<HTMLElement>("[cmdk-group-heading]") ?? null),
        ref
      ),
    [ref]
  )
  return (
    <CommandPrimitive.Group
      ref={setRef}
      data-slot="command-group"
      className={cn("pk-command-group", className)}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      // A listbox may only own options and groups; inside one the rule is decoration. cmdk sets
      // role="separator" after the props, so it is hidden from the tree instead.
      aria-hidden="true"
      className={cn("pk-command-separator", className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  indicator = true,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item> & {
  /** `false` for an item that acts and is never checked: its words take the check mark's room. */
  indicator?: boolean
}) {
  const setRef = React.useMemo(() => mergeRefs<HTMLDivElement>(scrollOnlyWhenFocused, ref), [ref])
  const hasShortcut = hasChildElement(children, (el) => el.type === CommandShortcut, true)
  return (
    <CommandPrimitive.Item
      ref={setRef}
      data-slot="command-item"
      data-has-shortcut={hasShortcut ? "" : undefined}
      className={cn(
        "pk-command-item group/command-item data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      {indicator && (
        <CheckIcon className="pk-command-item-indicator ml-auto opacity-0 group-data-[has-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
      )}
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({
  className,
  ref,
  ...props
}: React.ComponentProps<"span">) {
  const localRef = React.useRef<HTMLSpanElement>(null)
  const setRef = React.useMemo(() => mergeRefs<HTMLSpanElement>((n) => { localRef.current = n }, ref), [ref])
  useAncestorFlag(localRef, '[data-slot="command-item"]', "data-has-shortcut")
  return (
    <span
      ref={setRef}
      data-slot="command-shortcut"
      className={cn("pk-command-shortcut shrink-0 whitespace-nowrap", className)}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
