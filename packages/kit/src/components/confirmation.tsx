"use client"

import * as React from "react"
import { CircleCheckIcon, CircleSlashIcon, ShieldAlertIcon } from "lucide-react"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"
import type { ToolState } from "./tool"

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
}

const ConfirmationContext = React.createContext<ConfirmationContextValue | null>(null)

function useConfirmation() {
  const context = React.useContext(ConfirmationContext)
  if (!context) throw new Error("Confirmation parts must be used within a Confirmation.")
  return context
}

/**
 * A tool call waiting on a person: what it will do, and the buttons that decide it. It stays on
 * screen whatever the tool line's open state, so nobody has to expand anything to find what they
 * are approving. Renders nothing while the call's input is still arriving.
 */
function Confirmation({
  state = "approval-requested",
  approval = {},
  className,
  ref,
  onFocusCapture,
  onBlurCapture,
  ...props
}: React.ComponentProps<"div"> & { state?: ToolState; approval?: ConfirmationApproval }) {
  const [busy, setBusy] = React.useState(false)
  const run = React.useCallback((action: () => unknown) => {
    const result = action()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setBusy(true)
      void (result as Promise<unknown>).finally(() => setBusy(false))
    }
  }, [])
  const context = React.useMemo(() => ({ state, approval, busy, run }), [state, approval, busy, run])
  const requested = state === "approval-requested"
  const rootRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, rootRef)
  // A decision made from the keyboard replaces the buttons with the outcome. Focus would fall to
  // <body> with the button; it goes to the outcome instead (or the block, when no outcome part is
  // rendered), so the next Tab carries on from here and the outcome is read out.
  const decidedFromHere = React.useRef(false)
  const wasRequested = React.useRef(requested)
  React.useLayoutEffect(() => {
    if (wasRequested.current && !requested && decidedFromHere.current) {
      const root = rootRef.current
      const outcome = root?.querySelector<HTMLElement>(
        '[data-slot="confirmation-accepted"], [data-slot="confirmation-rejected"]'
      )
      const active = root?.ownerDocument.activeElement
      if (root && (!active || active === root.ownerDocument.body || root.contains(active))) {
        ;(outcome ?? root).focus({ preventScroll: true })
      }
    }
    if (!requested) decidedFromHere.current = false
    wasRequested.current = requested
  }, [requested])
  if (state === "input-streaming" || state === "input-available") return null
  return (
    <ConfirmationContext.Provider value={context}>
      <div
        ref={composedRef}
        data-slot="confirmation"
        tabIndex={requested ? undefined : -1}
        onFocusCapture={(event) => {
          onFocusCapture?.(event)
          if ((event.target as HTMLElement).closest('[data-slot="confirmation-actions"]')) {
            decidedFromHere.current = true
          }
        }}
        onBlurCapture={(event) => {
          onBlurCapture?.(event)
          const next = event.relatedTarget as Node | null
          if (next && !event.currentTarget.contains(next)) decidedFromHere.current = false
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

/** The question, with a shield mark while it waits. */
function ConfirmationTitle({ className, children, ...props }: React.ComponentProps<"div">) {
  const { state } = useConfirmation()
  return (
    <div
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
function ConfirmationDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="confirmation-description"
      className={cn("pk-confirmation-description wrap-break-word", className)}
      {...props}
    />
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
  onClick,
  disabled,
  focusableWhenDisabled = true,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => unknown
}) {
  const { busy, run } = useConfirmation()
  return (
    <Button
      data-slot="confirmation-action"
      size={size}
      disabled={disabled || busy}
      focusableWhenDisabled={focusableWhenDisabled}
      onClick={(event) => run(() => onClick?.(event))}
      {...props}
    />
  )
}

export {
  Confirmation,
  ConfirmationTitle,
  ConfirmationDescription,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
  ConfirmationActions,
  ConfirmationAction,
  type ConfirmationApproval,
}
