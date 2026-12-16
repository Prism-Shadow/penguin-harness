"use client"

import * as React from "react"
import { cn } from "../lib/utils"

type StagedProgressStatus = "running" | "waiting" | "stopped" | "failed"

const StageContext = React.createContext<{ state: "done" | "pending" | StagedProgressStatus; amount?: number }>({
  state: "pending",
})

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * One bar for a job that runs in a few stages, such as an install: check, download, start. The
 * bar is cut into one segment per `StagedProgressStage`, so the stage boundaries show without a
 * label on each. Stages before `value` are full and stages after it empty; the current one is
 * filled to `stageValue` (0 to 1), or pulses while its amount is unknown. `status="waiting"`
 * leaves it still and empty (the person's turn). `status="stopped"` keeps its fill in the warning
 * color (someone paused or stopped it there) and `status="failed"` in the destructive color (it
 * failed there). `value` equal to the number of stages is the finished bar.
 *
 * It is one `progressbar`: name it with `aria-label` and say the stage in words with
 * `aria-valuetext`.
 */
function StagedProgress({
  value,
  stageValue,
  status = "running",
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** The index of the stage under way. */
  value: number
  /** How far the current stage is, from 0 to 1, when its amount is known. */
  stageValue?: number
  status?: StagedProgressStatus
}) {
  const stages = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<{ weight?: number }>[]
  const weights = stages.map((s) => s.props.weight ?? 1)
  const total = weights.reduce((a, b) => a + b, 0)
  const done = weights.reduce(
    (sum, w, i) => sum + (i < value ? w : i === value ? w * clamp01(stageValue ?? 0) : 0),
    0
  )
  const finished = value >= stages.length
  const unknown = !finished && status === "running" && stageValue === undefined
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={unknown ? undefined : Math.round(total > 0 ? (done / total) * 100 : 0)}
      data-slot="staged-progress"
      data-status={finished ? "finished" : status}
      className={cn("pk-staged-progress flex w-full", className)}
      {...props}
    >
      {stages.map((stage, i) => (
        <StageContext.Provider
          key={stage.key ?? i}
          value={{
            state: i < value ? "done" : i > value ? "pending" : status,
            amount: stageValue === undefined ? undefined : clamp01(stageValue),
          }}
        >
          {stage}
        </StageContext.Provider>
      ))}
    </div>
  )
}

/** One stage's segment. `weight` is its share of the bar beside the others (1 by default). */
function StagedProgressStage({
  weight = 1,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { weight?: number }) {
  const { state, amount } = React.useContext(StageContext)
  const fill =
    state === "done" ? 1 : state === "running" ? amount : state === "stopped" || state === "failed" ? (amount ?? 1 / 3) : 0
  const live = state === "running" && amount === undefined
  return (
    <div
      data-slot="staged-progress-stage"
      data-state={state}
      className={cn("pk-staged-progress-stage relative min-w-0 overflow-hidden", className)}
      style={{ flex: `${weight} 1 0`, ...style }}
      {...props}
    >
      {/* One fill, always there: a reset slides it back to 0, and the live third (a running
          stage with no amount yet) is the same bar at a third, so going live slides too. */}
      <div
        data-slot="staged-progress-fill"
        className={cn(
          "pk-staged-progress-fill absolute inset-0 origin-left transition-transform duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) rtl:origin-right",
          live && "pk-staged-progress-fill-live animate-pulse"
        )}
        style={{ transform: `scaleX(${live ? 1 / 3 : (fill ?? 0)})` }}
      />
    </div>
  )
}

export { StagedProgress, StagedProgressStage, type StagedProgressStatus }
