"use client"

import * as React from "react"
import { CircleCheckIcon, CircleDotIcon, CircleIcon, CircleXIcon, RouteIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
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

/** The plan's line: a route mark, then `PlanTitle` and `PlanProgress`. */
function PlanTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const { isStreaming } = React.useContext(PlanContext)
  return (
    <TraceCollapsibleTrigger
      data-slot="plan-trigger"
      className={cn("pk-plan-trigger", className)}
      {...props}
    >
      <TraceLine status={isStreaming ? "running" : undefined}>
        <TraceIcon>
          <RouteIcon />
        </TraceIcon>
        {children}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

function PlanTitle(props: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle data-slot="plan-title" {...props} />
}

/** "2 of 5 done", from the kit string `planProgress`. Children replace it. */
function PlanProgress({
  done,
  total,
  children,
  ...props
}: React.ComponentProps<typeof TraceDescription> & { done: number; total: number }) {
  const t = useKitStrings()
  return (
    <TraceDescription data-slot="plan-progress" {...props}>
      {children ?? fill(t.planProgress, { done, total })}
    </TraceDescription>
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

function PlanDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p data-slot="plan-description" className={cn("pk-plan-description", className)} {...props} />
  )
}

/** The steps, in order. */
function PlanSteps({ className, ...props }: React.ComponentProps<typeof Trace>) {
  return <Trace data-slot="plan-steps" role="list" className={cn("pk-plan-steps", className)} {...props} />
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
  PlanTrigger,
  PlanTitle,
  PlanProgress,
  PlanContent,
  PlanDescription,
  PlanSteps,
  PlanStep,
  PlanStepTitle,
  type PlanStepStatus,
}
