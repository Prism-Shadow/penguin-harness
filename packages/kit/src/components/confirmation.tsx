"use client"

import * as React from "react"
import { CircleCheckIcon, CircleSlashIcon, ShieldAlertIcon, TriangleAlertIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { usePresence, useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Kbd, KbdGroup } from "./kbd"
import { useKitStrings } from "./kit-provider"
import { RadioGroup, RadioGroupItem } from "./radio-group"
import type { ToolState } from "./tool"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"
import { part } from "../lib/part"

/** The AI SDK's approval record on a tool part. */
type ConfirmationApproval = {
  id?: string
  /** Set once the person decided. */
  approved?: boolean
  reason?: string
}

type ConfirmationContextValue = {
  state: ToolState
  approval: ConfirmationApproval
  busy: boolean
  run: (action: () => unknown) => void
  titleId: string
  /** Y, N and the digits answer now, so they show. */
  keysLive: boolean
  shortcutsLive: boolean
}

const ConfirmationContext = React.createContext<ConfirmationContextValue | null>(null)

function useConfirmation() {
  const context = React.useContext(ConfirmationContext)
  if (!context) throw new Error("Confirmation parts must be used within a Confirmation.")
  return context
}

/** True while a key moves the focus: Tab, an arrow, or a ConfirmationQueue's J and K. */
let steering = false
function steer() {
  steering = true
  setTimeout(() => (steering = false))
}

/** The key that decided may still be held: its repeats do nothing where the focus goes now. */
function endRepeats({ defaultView }: Document) {
  const listening = new AbortController()
  const stop = (event: KeyboardEvent) => {
    if (event.type === "keyup" || !event.repeat) return listening.abort()
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of ["keydown", "keyup"] as const)
    defaultView?.addEventListener(type, stop, { capture: true, signal: listening.signal })
}

/**
 * A tool call waiting on a person: what it will do, and the buttons that decide it. It stays on
 * screen whatever the tool line's open state, so nobody has to expand anything to find what they
 * are approving. Renders nothing while the call's input is still arriving.
 */
function Confirmation({
  state = "approval-requested",
  approval = {},
  shortcutsLive = true,
  className,
  ref,
  onFocusCapture,
  onBlurCapture,
  onMouseDownCapture,
  onClickCapture,
  onKeyDown,
  ...props
}: React.ComponentProps<"div"> & {
  state?: ToolState
  approval?: ConfirmationApproval
  /**
   * Whether the keys answer this confirmation now: the actions' `shortcut`s, and the letters and
   * digits with the focus inside. Where several wait, they answer one; the others show their
   * `shortcut`s dimmed.
   */
  shortcutsLive?: boolean
}) {
  const [busy, setBusy] = React.useState(false)
  const run = React.useCallback((action: () => unknown) => {
    const result = action()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setBusy(true)
      void (result as Promise<unknown>).finally(() => setBusy(false))
    }
  }, [])
  const titleId = React.useId()
  const [keysLive, setKeysLive] = React.useState(false)
  const context = React.useMemo(
    () => ({ state, approval, busy, run, titleId, keysLive, shortcutsLive }),
    [state, approval, busy, run, titleId, keysLive, shortcutsLive]
  )
  const requested = state === "approval-requested"
  const rootRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, rootRef)
  // Deciding swaps the request, scope and buttons for the outcome line: the block closes to its
  // new height while the outcome fades in, instead of jumping.
  useSwapAnimation(rootRef, requested, { height: true })
  // Once decided, the buttons go and the focus would fall to <body> with them. It goes back to
  // where it was before it came in here (the message box, say). In a queue it stays, on the
  // outcome, so J carries on from here; the outcome is also where it goes with no way back.
  const queued = React.useContext(QueueContext) !== null
  const focus = React.useRef({
    inside: false,
    from: null as HTMLElement | null,
    keys: false,
    away: false,
  }).current
  const leave = React.useCallback(
    (root: HTMLElement, outcome?: HTMLElement | null) => {
      const { activeElement, body } = root.ownerDocument
      const lost = !activeElement || activeElement === body || root.contains(activeElement)
      if (!focus.inside || !lost) return
      focus.inside = false
      endRepeats(root.ownerDocument)
      const from = queued ? null : focus.from
      if (from?.isConnected && !from.closest("[inert]")) from.focus({ preventScroll: true })
      if (root.ownerDocument.activeElement === from) return
      const fallback = outcome ?? root.parentElement?.closest<HTMLElement>("[tabindex]")
      fallback?.focus({ preventScroll: true })
    },
    [focus, queued]
  )
  const wasRequested = React.useRef(requested)
  React.useLayoutEffect(() => {
    const root = rootRef.current
    if (wasRequested.current && !requested && root) {
      const outcome = root.querySelector<HTMLElement>(
        '[data-slot="confirmation-accepted"], [data-slot="confirmation-rejected"]'
      )
      leave(root, outcome ?? root)
    }
    wasRequested.current = requested
  }, [requested, leave])
  // A host may take the whole block away once it is decided.
  React.useLayoutEffect(() => {
    const root = rootRef.current
    return () => {
      if (root) leave(root)
    }
  }, [leave])
  React.useEffect(() => {
    const { ownerDocument } = rootRef.current ?? {}
    if (!requested || !ownerDocument) return
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === "Tab" || key.startsWith("Arrow")) steer()
    }
    ownerDocument.addEventListener("keydown", onKey, true)
    return () => ownerDocument.removeEventListener("keydown", onKey, true)
  }, [requested])
  if (state === "input-streaming" || state === "input-available") return null
  return (
    <ConfirmationContext.Provider value={context}>
      <div
        ref={composedRef}
        data-slot="confirmation"
        // Focusable from script while it waits too, so a ConfirmationQueue can move between them.
        tabIndex={-1}
        aria-labelledby={requested ? titleId : undefined}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || !requested || !focus.keys || !shortcutsLive) return
          const key = shortcutKey(event)
          if (!key) return
          const root = event.currentTarget
          let target: HTMLElement | null | undefined
          if (key === "y" || key === "n") {
            target = root.querySelector<HTMLElement>(
              `[data-slot="confirmation-action"][data-decision="${key === "y" ? "allow" : "deny"}"]`
            )
          } else if (/^[1-9]$/.test(key)) {
            target = root.querySelectorAll<HTMLElement>('[data-slot="confirmation-scope-item"] [role="radio"]')[
              Number(key) - 1
            ]
          }
          if (!target) return
          event.preventDefault()
          if (target.getAttribute("aria-disabled") === "true") return
          target.focus()
          target.click()
        }}
        // Y and N answer only once a key has moved the focus here. After a click in the block (to
        // copy from the command, say), or when a dialog gives the focus back, a person may believe
        // they are typing into the message box, and the first letter of "yes" would allow the call.
        // The buttons drop the letters after the click, not under it.
        onMouseDownCapture={(event) => {
          onMouseDownCapture?.(event)
          steering = false
          focus.keys = false
        }}
        onClickCapture={(event) => {
          onClickCapture?.(event)
          setKeysLive(focus.keys)
        }}
        onFocusCapture={(event) => {
          onFocusCapture?.(event)
          // The window came back to the front: the focus was here all along.
          if (focus.away) return void (focus.away = false)
          const from = event.relatedTarget as HTMLElement | null
          if (!event.currentTarget.contains(from)) focus.from = from
          focus.inside = true
          if (!steering) return
          focus.keys = true
          setKeysLive(true)
        }}
        onBlurCapture={(event) => {
          onBlurCapture?.(event)
          const { activeElement } = event.currentTarget.ownerDocument
          focus.away = activeElement === event.target
          if (focus.away || event.currentTarget.contains(event.relatedTarget)) return
          // Made inert while it leaves the screen: decided, as when it is taken away.
          if (!event.relatedTarget && event.currentTarget.closest("[inert]")) leave(event.currentTarget)
          focus.inside = false
          focus.keys = false
          setKeysLive(false)
        }}
        data-state={state}
        data-requested={requested || undefined}
        role={requested ? "group" : undefined}
        className={cn("pk-confirmation flex min-w-0 flex-col", className)}
        {...props}
      />
    </ConfirmationContext.Provider>
  )
}

/**
 * A small line over the title naming the tool that asks ("Run command", "Push"). The title then
 * says what is being approved in the person's terms, not the tool's name a second time.
 */
const ConfirmationCaption = part("div", "pk-confirmation-caption", "min-w-0 wrap-break-word")

/**
 * The question, with a shield mark while it waits: what is being approved ("Publish to npm"),
 * not the name of the tool (that is the `ConfirmationCaption`, or the row above).
 */
function ConfirmationTitle({ className, children, ...props }: React.ComponentProps<"div">) {
  const { state, titleId } = useConfirmation()
  return (
    <div
      id={titleId}
      data-slot="confirmation-title"
      className={cn("pk-confirmation-title flex min-w-0 items-start", className)}
      {...props}
    >
      {state === "approval-requested" && <ShieldAlertIcon aria-hidden="true" className="pk-confirmation-icon" />}
      <span className="min-w-0 wrap-break-word">{children}</span>
    </div>
  )
}

/**
 * Why the call asks when the person's approval mode would not have (a project rule), or any
 * other line of context. Muted, under the title.
 */
const ConfirmationDescription = part("p", "pk-confirmation-description", "wrap-break-word")

/**
 * What a person has to know before they decide: that a path leads outside the workspace, say. One
 * sentence in ink beside a warning mark, right under the title, over the call itself; shown only
 * while the call waits.
 */
function ConfirmationWarning({ className, children, ...props }: React.ComponentProps<"div">) {
  const { state } = useConfirmation()
  if (state !== "approval-requested") return null
  return (
    <div
      data-slot="confirmation-warning"
      className={cn("pk-confirmation-warning flex min-w-0 items-start gap-2 wrap-anywhere", className)}
      {...props}
    >
      <TriangleAlertIcon aria-hidden="true" className="pk-confirmation-icon" />
      <span className="min-w-0">{children}</span>
    </div>
  )
}

/** Shown only while the call waits: the command or the payload to read before deciding. */
function ConfirmationRequest({ className, ...props }: React.ComponentProps<"div">) {
  const { state } = useConfirmation()
  if (state !== "approval-requested") return null
  return (
    <div
      data-slot="confirmation-request"
      className={cn("pk-confirmation-request min-w-0", className)}
      {...props}
    />
  )
}

function Outcome({
  show,
  icon,
  slot,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { show: boolean; icon: React.ReactNode; slot: string }) {
  if (!show) return null
  return (
    <div
      data-slot={slot}
      role="status"
      tabIndex={-1}
      className={cn("pk-confirmation-outcome flex min-w-0 items-center", className)}
      {...props}
    >
      {icon}
      <span className="min-w-0 wrap-break-word">{children}</span>
    </div>
  )
}

/** Shown once the person allowed the call. */
function ConfirmationAccepted(props: React.ComponentProps<"div">) {
  const { state, approval } = useConfirmation()
  return (
    <Outcome
      slot="confirmation-accepted"
      show={state !== "approval-requested" && state !== "output-denied" && approval.approved !== false}
      icon={<CircleCheckIcon aria-hidden="true" />}
      {...props}
    />
  )
}

/** Shown once the person denied the call. */
function ConfirmationRejected(props: React.ComponentProps<"div">) {
  const { state, approval } = useConfirmation()
  return (
    <Outcome
      slot="confirmation-rejected"
      show={state === "output-denied" || (state !== "approval-requested" && approval.approved === false)}
      icon={<CircleSlashIcon aria-hidden="true" />}
      {...props}
    />
  )
}

/** The buttons, shown only while the call waits. */
function ConfirmationActions({ className, ...props }: React.ComponentProps<"div">) {
  const { state } = useConfirmation()
  if (state !== "approval-requested") return null
  return (
    <div
      data-slot="confirmation-actions"
      className={cn("pk-confirmation-actions flex flex-wrap items-center", className)}
      {...props}
    />
  )
}

/**
 * One decision. If `onClick` returns a promise, every action in the confirmation stays disabled
 * until it settles, so a decision is never sent twice. While it waits the buttons stay focusable
 * (`aria-disabled`), so the focus does not drop to the page.
 */
function ConfirmationAction({
  size = "sm",
  variant,
  decision,
  shortcut,
  onClick,
  disabled,
  focusableWhenDisabled = true,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => unknown
  /**
   * What the button decides. `"allow"` answers to Y and `"deny"` to N once the keyboard has
   * brought the focus into the confirmation, shows the key while it does, and sets the look
   * (primary for allow, outline for deny) unless `variant` is given.
   */
  decision?: "allow" | "deny"
  /**
   * The keys with which the app answers this from anywhere, one by one as it writes them
   * (`["⌃", "⌘", "Y"]`). They stand in the button's tooltip, dimmed until the confirmation is
   * `shortcutsLive`; the button shows its word alone. The app binds them.
   */
  shortcut?: readonly string[] | null
}) {
  const { busy, run, keysLive, shortcutsLive } = useConfirmation()
  const letter = decision === "allow" ? "Y" : decision === "deny" ? "N" : undefined
  const button = (
    <Button
      data-slot="confirmation-action"
      data-decision={decision}
      aria-keyshortcuts={letter}
      size={size}
      variant={variant ?? (decision === "deny" ? "outline" : undefined)}
      disabled={disabled || busy}
      focusableWhenDisabled={focusableWhenDisabled}
      onClick={(event) => run(() => onClick?.(event))}
      {...props}
    >
      {children}
      {!shortcut && keysLive && letter && (
        <KbdGroup
          aria-hidden="true"
          data-slot="confirmation-action-key"
          className="pk-confirmation-action-key"
        >
          <Kbd>{letter}</Kbd>
        </KbdGroup>
      )}
    </Button>
  )
  if (!shortcut || shortcut.length === 0) return button
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent className="px-1.5">
        <KbdGroup
          data-slot="confirmation-action-key"
          data-idle={!shortcutsLive || undefined}
          className="data-idle:opacity-40"
        >
          {shortcut.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </KbdGroup>
      </TooltipContent>
    </Tooltip>
  )
}

/** The key a shortcut reads from: a plain letter or digit, not typed into a field. */
function shortcutKey(event: React.KeyboardEvent): string | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return undefined
  const target = event.target as HTMLElement
  if (target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return undefined
  return event.key.length === 1 ? event.key.toLowerCase() : undefined
}

/**
 * How far an approval reaches: this call only, the session, the project, always. A radio group,
 * shown only while the call waits. Keys 1 to 9 pick an item where Y and N answer. Pass the chosen
 * value along with the decision.
 */
function ConfirmationScope({
  className,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof RadioGroup>) {
  const { state } = useConfirmation()
  const t = useKitStrings()
  if (state !== "approval-requested") return null
  return (
    <RadioGroup
      data-slot="confirmation-scope"
      aria-label={ariaLabel ?? t.approvalScope}
      className={cn("pk-confirmation-scope flex flex-col", className)}
      {...props}
    />
  )
}

/** One scope: its label, and an optional line under it (what an "always" rule would match). */
function ConfirmationScopeItem({
  value,
  disabled,
  description,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"label">, "children"> & {
  value: string
  disabled?: boolean
  description?: React.ReactNode
  children: React.ReactNode
}) {
  const descriptionId = React.useId()
  return (
    <label
      data-slot="confirmation-scope-item"
      className={cn("pk-confirmation-scope-item flex min-w-0 items-start", className)}
      {...props}
    >
      <RadioGroupItem
        value={value}
        disabled={disabled}
        aria-describedby={description ? descriptionId : undefined}
        className="mt-0.5"
      />
      <span className="flex min-w-0 flex-col">
        <span className="wrap-break-word">{children}</span>
        {description && (
          <span id={descriptionId} className="pk-confirmation-scope-description wrap-break-word">
            {description}
          </span>
        )}
      </span>
    </label>
  )
}

type QueueContextValue = { count: number; next: () => void }
const QueueContext = React.createContext<QueueContextValue | null>(null)

function pending(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-slot="confirmation"][data-requested]'))
}

/**
 * Wraps a run of messages that may hold several confirmations. J moves the focus to the next one
 * still waiting and K to the previous, from anywhere inside; ConfirmationQueueNext does the same
 * from a button and says how many wait.
 */
function ConfirmationQueue({ className, ref, onKeyDown, ...props }: React.ComponentProps<"div">) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, rootRef)
  const [count, setCount] = React.useState(0)
  React.useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const update = () => setCount(pending(root).length)
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-requested"] })
    return () => observer.disconnect()
  }, [])
  const move = React.useCallback((step: 1 | -1) => {
    const root = rootRef.current
    if (!root) return false
    const list = pending(root)
    if (!list.length) return false
    const active = root.ownerDocument.activeElement
    const current = list.findIndex((el) => el.contains(active))
    let index: number
    if (current >= 0) index = (current + step + list.length) % list.length
    else {
      // Not in one: the first one after the focus going down, the last one before it going up.
      const after = list.findIndex(
        (el) => !!active && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
      index = step === 1 ? (after < 0 ? 0 : after) : (after <= 0 ? list.length : after) - 1
    }
    const target = list[index]
    steer()
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: "nearest" })
    return true
  }, [])
  const context = React.useMemo(() => ({ count, next: () => void move(1) }), [count, move])
  return (
    <QueueContext.Provider value={context}>
      <div
        ref={composedRef}
        data-slot="confirmation-queue"
        className={className}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.shiftKey) return
          const key = shortcutKey(event)
          if ((key === "j" || key === "k") && move(key === "j" ? 1 : -1)) event.preventDefault()
        }}
        {...props}
      />
    </QueueContext.Provider>
  )
}

/**
 * Jumps to the next confirmation still waiting, and says how many wait. Renders nothing when none
 * does. Place it inside the ConfirmationQueue, where the person will see it (above the composer).
 */
function ConfirmationQueueNext({
  size = "sm",
  variant = "secondary",
  children,
  onClick,
  ref,
  ...props
}: React.ComponentProps<typeof Button>) {
  const queue = React.useContext(QueueContext)
  const t = useKitStrings()
  if (!queue) throw new Error("ConfirmationQueueNext must be used within a ConfirmationQueue.")
  // It fades in when the first confirmation starts waiting and out after the last is decided,
  // still showing the last count while it leaves.
  const presenceRef = React.useRef<HTMLButtonElement>(null)
  const mounted = usePresence(presenceRef, queue.count > 0)
  const composedRef = useComposedRefs(ref, presenceRef)
  const lastCount = React.useRef(queue.count)
  if (queue.count > 0) lastCount.current = queue.count
  if (!mounted) return null
  return (
    <Button
      ref={composedRef}
      data-slot="confirmation-queue-next"
      size={size}
      variant={variant}
      aria-keyshortcuts="J"
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) queue.next()
      }}
      {...props}
    >
      {children ?? fill(t.approvalsWaiting, { count: lastCount.current })}
      <KbdGroup aria-hidden="true" className="pk-confirmation-action-key">
        <Kbd>J</Kbd>
      </KbdGroup>
    </Button>
  )
}

export {
  Confirmation,
  ConfirmationCaption,
  ConfirmationTitle,
  ConfirmationDescription,
  ConfirmationWarning,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
  ConfirmationActions,
  ConfirmationAction,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationQueue,
  ConfirmationQueueNext,
  type ConfirmationApproval,
}
