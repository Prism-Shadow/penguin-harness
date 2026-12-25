"use client"

import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import * as React from "react"
import { Toast as ToastPrimitive } from "@base-ui/react/toast"
import { useAncestorFlag } from "../lib/dom-flag"
import { getStyleEpoch } from "../lib/env"
import { useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import { Progress } from "./progress"

const manager = ToastPrimitive.createToastManager()

type ToastOptions = Parameters<typeof manager.add>[0]
type ToastMessage = ToastOptions["title"]

/**
 * Options of the Sonner-style calls: Base UI's toast options plus Sonner's `duration` (ms, maps to
 * `timeout`) and `action` (a label and a click handler, maps to `actionProps`).
 */
type ToastCallOptions = Omit<ToastOptions, "title"> & {
  /** Sonner's name for `timeout`: ms before the toast closes itself; `0` keeps it open. */
  duration?: number
  /** Sonner's action button. Base UI's `actionProps` takes any button props instead. */
  action?: {
    label: React.ReactNode
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
  }
}

type ToastPromiseState<Value> =
  | string
  | ToastCallOptions
  | ((value: Value) => string | ToastCallOptions)

/** Sonner-style promise options: `error` may be left out (a generic error title is shown). */
interface ToastPromiseOptions<Value> {
  loading: string | ToastCallOptions
  success: ToastPromiseState<Value>
  error?: ToastPromiseState<unknown>
}

let count = 0
const newId = () => `pk-toast-${++count}`

/** The longest a toast waits for its letters, ms: that it comes matters more than how. */
const LETTERS_MS = 100
const waiting = new Map<string, { options: ToastOptions }>()

let family = { epoch: -1, name: "" }
function fontFamily() {
  const epoch = getStyleEpoch()
  if (family.epoch !== epoch) family = { epoch, name: getComputedStyle(document.body).fontFamily }
  return family.name
}

/**
 * Loads the letters of a toast the page has not shown yet; null when it has them all. Without them
 * the browser first looks for others to draw, and lays the page out again as they come.
 */
function lettersOf({ title, description, actionProps }: ToastOptions): Promise<unknown> | null {
  const fonts = typeof document === "undefined" ? undefined : document.fonts
  if (!fonts?.check) return null
  try {
    const missing = ([[500, title], [400, description], [500, actionProps?.children]] as const).flatMap(
      ([weight, text]) => {
        if (typeof text !== "string") return []
        const font = `${weight} 14px ${fontFamily()}`
        return fonts.check(font, text) ? [] : [fonts.load(font, text)]
      }
    )
    return missing.length ? Promise.all(missing) : null
  } catch {
    // A family the browser can't read.
    return null
  }
}

/** Base UI's manager, for toasts that come once their letters are there. */
const toastManager = {
  ...manager,
  add: (options: ToastOptions) => {
    const id = options.id || newId()
    const letters = lettersOf(options)
    waiting.delete(id)
    if (!letters) return manager.add({ ...options, id })
    const entry = { options }
    const come = () => {
      if (waiting.get(id) !== entry) return
      waiting.delete(id)
      manager.add({ ...entry.options, id })
    }
    waiting.set(id, entry)
    setTimeout(come, LETTERS_MS)
    letters.then(come, come)
    return id
  },
  update: (id: string, changes: ToastOptions | ((now: ToastOptions) => ToastOptions)) => {
    const entry = waiting.get(id)
    if (entry) entry.options = { ...entry.options, ...(typeof changes === "function" ? changes(entry.options) : changes) }
    else manager.update(id, changes as ToastOptions)
  },
  close: (id?: string) => {
    for (const [key, { options }] of [...waiting]) {
      if (id !== undefined && id !== key) continue
      waiting.delete(key)
      options.onClose?.()
      options.onRemove?.()
    }
    manager.close(id)
  },
} as typeof manager

/** Marks a toast added with `toast.custom`; ToastList renders its `render` instead of the default layout. */
const CUSTOM = Symbol.for("penguin-kit.toast.custom")
type CustomToastData = { [CUSTOM]: (id: string) => React.ReactNode }
/** A progress toast's amount, 0–100, or `null` while there is none yet (a spinner shows instead). */
const PROGRESS = Symbol.for("penguin-kit.toast.progress")
const OPERATION = Symbol.for("penguin-kit.toast.operation")
type ProgressToastData = { [PROGRESS]?: number | null; [OPERATION]?: boolean }
/** Marks the error state of a `toast.promise` called without `error`; ToastList shows a generic message. */
const GENERIC_ERROR = Symbol.for("penguin-kit.toast.generic-error")

function toBaseOptions({ duration, action, ...options }: ToastCallOptions = {}): Omit<ToastOptions, "title"> {
  return {
    ...options,
    ...(duration !== undefined && { timeout: duration }),
    ...(action && {
      actionProps: { ...options.actionProps, children: action.label, onClick: action.onClick },
    }),
  }
}

/**
 * A promise state as Base UI takes it. A bare string is the toast's title, as in Sonner (Base UI
 * would make it the muted description), so `toast.promise(p, { loading: "Saving…" })` reads in ink.
 */
function toBaseState<Value>(state: ToastPromiseState<Value>) {
  const one = (value: string | ToastCallOptions): ToastOptions =>
    typeof value === "string" ? { title: value, description: undefined } : toBaseOptions(value)
  return typeof state === "function" ? (value: Value) => one(state(value)) : one(state)
}

function show(title: ToastMessage, options?: ToastCallOptions) {
  return toastManager.add({ ...toBaseOptions(options), title })
}

function typed(type: string) {
  return (title: ToastMessage, options?: Omit<ToastCallOptions, "type">) =>
    toastManager.add({ ...toBaseOptions(options), title, type })
}

/**
 * The toast manager. Call it Sonner-style (`toast("Saved")`, `toast.success("Saved", { description,
 * duration, action: { label, onClick } })`, `toast.promise(p, { loading, success, error? })`,
 * `toast.message`, `toast.custom`, `toast.dismiss`) or use the Base UI manager methods
 * (`toast.add`, `toast.update`, `toast.close`) directly.
 */
const toast = Object.assign(show, toastManager, {
  message: show,
  success: typed("success"),
  error: typed("error"),
  info: typed("info"),
  warning: typed("warning"),
  loading: typed("loading"),
  /** Renders your own content inside the toast frame (Sonner's `toast.custom`). Returns the id. */
  custom: (render: (id: string) => React.ReactNode, options?: ToastCallOptions) => {
    const id = options?.id ?? newId()
    return toastManager.add({
      ...toBaseOptions(options),
      id,
      data: { ...(options?.data as object), [CUSTOM]: render } satisfies CustomToastData,
    })
  },
  /**
   * Shows one toast through a promise's loading, success and error states. Takes Base UI's options
   * or Sonner's (`error` optional, `duration` and `action` allowed). Resolves like the promise.
   */
  promise: <Value,>(promise: Promise<Value>, { loading, success, error }: ToastPromiseOptions<Value>) => {
    const handled = toastManager.promise(promise, {
      loading: toBaseState(loading) as ToastOptions,
      success: toBaseState(success),
      error:
        error === undefined
          ? { title: undefined, description: undefined, data: { [GENERIC_ERROR]: true } }
          : toBaseState(error),
    })
    // Sonner callers ignore the return value; the toast already reports the failure, so a
    // rejection nobody awaits must not surface as an unhandled error. Awaiting it still rejects.
    handled.catch(() => {})
    return handled
  },
  /**
   * A toast for work that takes a while: a bar under the title, filled to `progress` (0–100;
   * leave it out or pass `null` for a spinner while there is no amount yet). It stays until the
   * work ends. Call it again with the returned `id` to move the bar or change the words, and end
   * it with `toast.success(title, { id })` or `toast.error(title, { id })`, which then close on
   * the usual timer. Returns the id.
   */
  progress: (
    title: ToastMessage,
    { progress, ...options }: ToastCallOptions & { progress?: number | null } = {}
  ) =>
    toastManager.add({
      ...toBaseOptions(options),
      title,
      type: "loading",
      data: { ...(options.data as object), [PROGRESS]: progress ?? null } satisfies ProgressToastData,
    }),
  dismiss: (id?: string) => toastManager.close(id as string),
})

function ToastProvider({ ...props }: ToastPrimitive.Provider.Props) {
  return <ToastPrimitive.Provider {...props} />
}

function ToastPortal({ ...props }: ToastPrimitive.Portal.Props) {
  return <ToastPrimitive.Portal data-slot="toast-portal" {...props} />
}

type ToastPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right"

function ToastViewport({
  className,
  position = "bottom-right",
  ...props
}: ToastPrimitive.Viewport.Props & {
  /** Corner or edge the toasts stack from. */
  position?: ToastPosition
}) {
  const t = useKitStrings()
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      aria-label={t.notifications}
      data-position={position}
      className={cn(
        "group/toast-viewport pointer-events-none fixed inset-x-4 z-60 mx-auto w-auto max-w-sm outline-none sm:mx-0 sm:w-full",
        // The stack grows away from its edge: --toast-sign is -1 at the bottom, 1 at the top.
        "data-[position^=bottom]:bottom-4 data-[position^=bottom]:[--toast-sign:-1] data-[position^=top]:top-4 data-[position^=top]:[--toast-sign:1]",
        "data-[position$=right]:sm:right-4 data-[position$=right]:sm:left-auto data-[position$=left]:sm:right-auto data-[position$=left]:sm:left-4 data-[position$=center]:sm:inset-x-0 data-[position$=center]:sm:mx-auto",
        className
      )}
      {...props}
    />
  )
}

function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        "pk-toast group/toast @container/toast pointer-events-auto absolute right-0 z-[calc(1000-var(--toast-index))] w-full border border-transparent bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-8 will-change-transform outline-none select-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-ring",
        "bottom-0 origin-bottom group-data-[position^=top]/toast-viewport:top-0 group-data-[position^=top]/toast-viewport:bottom-auto group-data-[position^=top]/toast-viewport:origin-top",
        "after:absolute after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-[''] after:top-full group-data-[position^=top]/toast-viewport:after:top-auto group-data-[position^=top]/toast-viewport:after:bottom-full",
        className
      )}
      {...props}
    />
  )
}

function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={cn(
        "flex h-full flex-wrap items-start gap-3 overflow-hidden p-4 transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) data-behind:opacity-0 data-expanded:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn("text-sm font-medium wrap-break-word", className)}
      {...props}
    />
  )
}

function ToastDescription({
  className,
  ...props
}: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("text-sm text-muted-foreground text-pretty wrap-break-word", className)}
      {...props}
    />
  )
}

/** The toast goes with the button that was pressed, so a press leaves the keyboard where it was. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault()

function ToastAction({
  className,
  render = <Button variant="outline" size="sm" />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      onMouseDown={keepFocus}
      className={cn("max-w-1/2 shrink-0 @max-[20rem]/toast:order-last @max-[20rem]/toast:max-w-full group-data-[has-icon]/toast:@max-[20rem]/toast:ml-7", className)}
      {...props}
    />
  )
}

function ToastClose({
  className,
  children,
  render = <Button variant="ghost" size="icon-sm" />,
  ...props
}: ToastPrimitive.Close.Props) {
  const t = useKitStrings()
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      onMouseDown={keepFocus}
      aria-label={t.closeToast}
      render={render}
      className={cn(
        "relative shrink-0 text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
        className
      )}
      {...props}
    >
      {children ?? (
        <XIcon aria-hidden="true" />
      )}
    </ToastPrimitive.Close>
  )
}

function ToastIcon({ type }: { type: string | undefined }) {
  const iconRef = React.useRef<HTMLSpanElement>(null)
  let icon: React.ReactNode = null

  if (type === "success") {
    icon = (
      <CircleCheckIcon aria-hidden="true" />
    )
  }

  if (type === "info") {
    icon = (
      <InfoIcon aria-hidden="true" />
    )
  }

  if (type === "warning") {
    icon = (
      <TriangleAlertIcon aria-hidden="true" />
    )
  }

  if (type === "error") {
    icon = (
      <OctagonXIcon className="text-destructive" aria-hidden="true" />
    )
  }

  if (type === "loading") {
    icon = (
      <Loader2Icon className="animate-spin" aria-hidden="true" />
    )
  }

  useAncestorFlag(iconRef, '[data-slot="toast"]', "data-has-icon", Boolean(icon))

  if (!icon) {
    return null
  }

  return (
    <span
      ref={iconRef}
      data-slot="toast-icon"
      className="mt-1.5 shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
    >
      {icon}
    </span>
  )
}

/**
 * A toast is a summary, not a document: the title stops at three lines and the description at
 * four, each ending in an ellipsis with its full text as a title. Screen readers get the whole
 * text. Detail that needs reading belongs behind the toast's action.
 */
function ToastText({ title }: { title?: React.ReactNode }) {
  const titleRef = useOverflowTitle<HTMLHeadingElement>({ lines: true })
  const descriptionRef = useOverflowTitle<HTMLParagraphElement>({ lines: true })
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 py-1 @max-[20rem]/toast:basis-[calc(100%-5rem)]">
      <ToastTitle ref={titleRef} className="line-clamp-3">
        {title}
      </ToastTitle>
      <ToastDescription ref={descriptionRef} className="line-clamp-4" />
    </div>
  )
}

function ToastList({
  closeButton = true,
  swipeDirection,
}: {
  closeButton?: boolean
  swipeDirection?: ToastPrimitive.Root.Props["swipeDirection"]
}) {
  const { toasts } = ToastPrimitive.useToastManager()
  const t = useKitStrings()

  return toasts.map((toastItem) => {
    const data = toastItem.data as
      | (Partial<CustomToastData> & ProgressToastData & { [GENERIC_ERROR]?: boolean })
      | undefined
    const custom = data?.[CUSTOM]
    const progress = toastItem.type === "loading" || data?.[OPERATION] ? data?.[PROGRESS] : undefined
    const bar = typeof progress === "number"
    const hasIcon =
      !custom &&
      !(bar && toastItem.type === "loading") &&
      (toastItem.type === "success" ||
        toastItem.type === "info" ||
        toastItem.type === "warning" ||
        toastItem.type === "error" ||
        toastItem.type === "loading")
    return (
      <Toast
        key={toastItem.id}
        toast={toastItem}
        swipeDirection={swipeDirection}
        data-has-icon={hasIcon ? "" : undefined}
      >
        {custom ? (
          <ToastContent>{custom(toastItem.id)}</ToastContent>
        ) : (
          <ToastContent>
            {bar && toastItem.type === "loading" ? null : <ToastIcon type={toastItem.type} />}
            <ToastText
              title={
                data?.[GENERIC_ERROR] === true && toastItem.type === "error"
                  ? t.somethingWentWrong
                  : undefined
              }
            />
            <ToastAction />
            {closeButton && <ToastClose />}
            {bar ? (
              <Progress
                value={Math.min(100, Math.max(0, progress))}
                aria-label={typeof toastItem.title === "string" ? toastItem.title : undefined}
                data-slot="toast-progress"
                className="pk-toast-progress order-last basis-full"
              />
            ) : null}
          </ToastContent>
        )}
      </Toast>
    )
  })
}

/**
 * Renders the toasts added with `toast()`. Takes Base UI's ToastProvider props (`limit`, `timeout`)
 * plus Sonner's `position`, `closeButton` and `duration`.
 */
function Toaster({
  children,
  toastManager: manager = toastManager,
  position = "bottom-right",
  closeButton = true,
  duration,
  timeout,
  ...props
}: ToastPrimitive.Provider.Props & {
  /** Corner or edge the toasts stack from. */
  position?: ToastPosition
  /** Show a close button on each toast. */
  closeButton?: boolean
  /** Sonner's name for `timeout`: ms before a toast closes itself. */
  duration?: number
}) {
  const top = position.startsWith("top")
  const side = position.endsWith("left") ? "left" : "right"
  return (
    <ToastProvider toastManager={manager} timeout={timeout ?? duration} {...props}>
      {children}
      <ToastPortal>
        <ToastViewport position={position}>
          <ToastList closeButton={closeButton} swipeDirection={[top ? "up" : "down", side]} />
        </ToastViewport>
      </ToastPortal>
    </ToastProvider>
  )
}

const createToastManager = ToastPrimitive.createToastManager
const useToastManager = ToastPrimitive.useToastManager

export {
  Toaster,
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  createToastManager,
  type ToastCallOptions,
  type ToastPosition,
  type ToastPromiseOptions,
  toast,
  useToastManager,
}

/** What `update` and `finish` change. */
export interface ProgressPatch {
  title?: string
  detail?: string
  value?: number
  max?: number
}

export interface ProgressHandle {
  update(patch: ProgressPatch): void
  /** The work is over: `failed` keeps the toast until it is closed. */
  finish(patch?: ProgressPatch & { failed?: boolean }): void
  /** Takes the toast away now. */
  close(): void
  /** True once the toast is gone — closed by the user, by `close`, or after finishing. */
  readonly closed: boolean
}

/** How long an operation runs before its toast appears, ms. */
export const PROGRESS_REVEAL_MS = 600
/** How long a toast that finished well stays, ms. */
export const PROGRESS_DONE_STAY_MS = 4000

type LifecycleState = "pending" | "running" | "done" | "failed" | "closed"

function toPercent(value: number | undefined, max: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value)) return null
  const limit = max ?? 100
  if (!Number.isFinite(limit) || limit <= 0) return 0
  return Math.min(100, Math.max(0, (value / limit) * 100))
}

/**
 * Starts a long-running operation's progress toast. It stays hidden until the operation has run
 * for `PROGRESS_REVEAL_MS` (unless it fails sooner, in which case the error toast appears right
 * away). Closing the toast stops tracking through `closed` without stopping the work itself.
 */
export function startProgress(init: ProgressPatch & { title: string }): ProgressHandle {
  let state: LifecycleState = "pending"
  let reading = init
  let toastId: string | undefined
  let doneTimer: ReturnType<typeof setTimeout> | undefined

  const handleToastClose = () => {
    state = "closed"
    toastId = undefined
    clearTimeout(revealTimer)
    clearTimeout(doneTimer)
  }

  const close = () => {
    const id = toastId
    handleToastClose()
    if (id !== undefined) toast.close(id)
  }

  const revealTimer = setTimeout(() => {
    if (state !== "pending") return
    state = "running"
    toastId = toast.progress(reading.title, {
      progress: toPercent(reading.value, reading.max),
      description: reading.detail,
      timeout: 0,
      onClose: handleToastClose,
    })
  }, PROGRESS_REVEAL_MS)

  return {
    update(patch) {
      if (state !== "pending" && state !== "running") return
      reading = { ...reading, ...patch }
      if (toastId !== undefined) {
        toast.update(toastId, {
          title: reading.title,
          description: reading.detail,
          data: { [PROGRESS]: toPercent(reading.value, reading.max) },
        })
      }
    },
    finish({ failed = false, ...patch } = {}) {
      if (state !== "pending" && state !== "running") return
      clearTimeout(revealTimer)
      if (state === "pending" && !failed) {
        handleToastClose()
        return
      }
      reading = { ...reading, ...patch }
      state = failed ? "failed" : "done"
      const final = {
        title: reading.title,
        description: reading.detail,
        type: failed ? "error" : "success",
        timeout: 0,
        data: { [OPERATION]: true, [PROGRESS]: failed ? toPercent(reading.value, reading.max) : 100 },
        onClose: handleToastClose,
      }
      if (toastId === undefined) toastId = toast.add(final)
      else toast.update(toastId, final)
      if (!failed) doneTimer = setTimeout(close, PROGRESS_DONE_STAY_MS)
    },
    close,
    get closed() {
      return state === "closed"
    },
  }
}
