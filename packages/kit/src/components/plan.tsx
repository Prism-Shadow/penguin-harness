"use client"

import * as React from "react"
import { CircleCheckIcon, CircleDotIcon, CircleIcon, CircleXIcon, RouteIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { MotionChildren } from "../lib/motion-children"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceHeadRowContext,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTitle,
  useTraceStickyHead,
} from "./trace"

const PlanContext = React.createContext<{ isStreaming: boolean }>({ isStreaming: false })

/**
 * The agent's plan: a Trace line ("Plan: migrate to Base UI", 2 of 5 done) that expands to its
 * steps. Open by default, since a plan is read before it is run. `isStreaming` shimmers the
 * title while the plan is still being written.
 */
function Plan({
  isStreaming = false,
  defaultOpen = true,
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsible> & { isStreaming?: boolean }) {
  const context = React.useMemo(() => ({ isStreaming }), [isStreaming])
  return (
    <PlanContext.Provider value={context}>
      <TraceCollapsible
        data-slot="plan"
        data-streaming={isStreaming || undefined}
        defaultOpen={defaultOpen}
        className={cn("pk-plan", className)}
        {...props}
      />
    </PlanContext.Provider>
  )
}

/** True inside a PlanHeader, where PlanTrigger and PlanDescription take their in-line form. */
const PlanHeaderContext = React.createContext(false)

function PlanLine({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const { isStreaming } = React.useContext(PlanContext)
  return (
    <TraceCollapsibleTrigger className={cn("pk-plan-trigger", className)} {...props}>
      <TraceLine status={isStreaming ? "running" : undefined}>
        <TraceIcon>
          <RouteIcon />
        </TraceIcon>
        {children}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

/**
 * The plan's line, as in AI SDK Elements: a route mark, then `PlanTitle` and `PlanDescription` (or
 * `PlanProgress`). The whole line opens and closes the plan. A `PlanAction` child is drawn after
 * the line, outside it, since a button cannot sit inside the line's button. `className` goes on
 * the row; the other props go on the line.
 */
function PlanHeader({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const line: React.ReactNode[] = []
  const actions: React.ReactNode[] = []
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type === PlanAction) actions.push(child)
    else line.push(child)
  })
  const head = useTraceStickyHead()
  return (
    <PlanHeaderContext.Provider value={true}>
      <TraceHeadRowContext.Provider value={true}>
        <div
          data-slot="plan-header"
          className={cn("pk-plan-header flex min-w-0 items-center", className)}
          {...head}
        >
          <PlanLine data-slot="plan-header-trigger" className="min-w-0" {...props}>
            {line}
          </PlanLine>
          {actions}
        </div>
      </TraceHeadRowContext.Provider>
    </PlanHeaderContext.Provider>
  )
}

/** Controls beside the plan's line (a button that runs or edits it). Put it inside PlanHeader. */
function PlanAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="plan-action"
      className={cn("pk-plan-action flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/**
 * Inside a PlanHeader it renders only its children: the whole line already opens the plan, where
 * AI SDK Elements draws a separate chevron button. On its own it is the line itself (the
 * short form of PlanHeader): a route mark, then `PlanTitle` and `PlanProgress`.
 */
function PlanTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const inHeader = React.useContext(PlanHeaderContext)
  if (inHeader) return <>{children}</>
  return (
    <PlanLine data-slot="plan-trigger" className={className} {...props}>
      {children}
    </PlanLine>
  )
}

function PlanTitle(props: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle data-slot="plan-title" {...props} />
}

/**
 * "2 of 5 done", from the kit string `planProgress`, at the row's end (the line's trailing meta,
 * as `TraceMeta`). Children replace it.
 */
function PlanProgress({
  done,
  total,
  children,
  ...props
}: React.ComponentProps<typeof TraceMeta> & { done: number; total: number }) {
  const t = useKitStrings()
  return (
    <TraceMeta data-slot="plan-progress" {...props}>
      {children ?? fill(t.planProgress, { done, total })}
    </TraceMeta>
  )
}

/** The expanded body: an optional lead paragraph (`PlanDescription`), then the steps. */
function PlanContent({
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent
      data-slot="plan-content"
      className={cn("pk-plan-content flex flex-col", className)}
      {...props}
    />
  )
}

/**
 * A lead paragraph above the steps, inside PlanContent. Inside PlanHeader it is the short fact at
 * the row's end instead ("2 of 4 done"), the line's trailing meta.
 */
function PlanDescription({ className, ...props }: React.ComponentProps<"p">) {
  const inHeader = React.useContext(PlanHeaderContext)
  if (inHeader) {
    return <TraceMeta data-slot="plan-description" className={className} {...(props as React.ComponentProps<"span">)} />
  }
  return (
    <p data-slot="plan-description" className={cn("pk-plan-description", className)} {...props} />
  )
}

/** A row under the plan, shown open or closed: a note, or buttons that act on the whole plan. */
function PlanFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="plan-footer"
      className={cn("pk-plan-footer flex min-w-0 flex-wrap items-center", className)}
      {...props}
    />
  )
}

/**
 * The steps, in order. A step inserted, removed or moved slides the others into place
 * (DESIGN.md §Motion): give each a stable `key`.
 */
function PlanSteps({ className, children, ...props }: React.ComponentProps<typeof Trace>) {
  return (
    <Trace data-slot="plan-steps" role="list" className={cn("pk-plan-steps relative", className)} {...props}>
      <MotionChildren>{children}</MotionChildren>
    </Trace>
  )
}

type PlanStepStatus = "pending" | "running" | "done" | "error"

/**
 * One step, with the mark of its status: an empty circle to do, a dotted one in progress (its
 * title shimmers), a check when done, a cross when it failed.
 */
function PlanStep({
  status = "pending",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof TraceLine>, "status"> & { status?: PlanStepStatus }) {
  return (
    <TraceLine
      data-slot="plan-step"
      data-step-status={status}
      role="listitem"
      status={status === "done" ? undefined : status}
      className={cn("pk-plan-step", className)}
      {...props}
    >
      <TraceIcon>
        {status === "done" ? (
          <CircleCheckIcon />
        ) : status === "running" ? (
          <CircleDotIcon />
        ) : status === "error" ? (
          <CircleXIcon />
        ) : (
          <CircleIcon />
        )}
      </TraceIcon>
      {children}
    </TraceLine>
  )
}

function PlanStepTitle(props: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle data-slot="plan-step-title" {...props} />
}

export {
  Plan,
  PlanHeader,
  PlanAction,
  PlanTrigger,
  PlanTitle,
  PlanProgress,
  PlanContent,
  PlanDescription,
  PlanSteps,
  PlanStep,
  PlanStepTitle,
  PlanFooter,
  type PlanStepStatus,
}
