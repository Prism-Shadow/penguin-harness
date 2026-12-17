"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { CheckIcon, XIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

type StepStatus = "complete" | "current" | "upcoming" | "error"

const StepperContext = React.createContext<{ value: number; orientation: "horizontal" | "vertical" }>({
  value: 0,
  orientation: "horizontal",
})
const StepContext = React.createContext<{ index: number; status: StepStatus; last: boolean }>({
  index: 0,
  status: "upcoming",
  last: false,
})

const stepperVariants = cva("pk-stepper flex", {
  variants: {
    orientation: {
      horizontal: "pk-stepper-orientation-horizontal flex-row",
      vertical: "pk-stepper-orientation-vertical flex-col",
    },
  },
  defaultVariants: { orientation: "horizontal" },
})

/**
 * The steps of a process and where it stands: a setup flow, an install, a release. `value` is
 * the index of the current step; the steps before it are complete and the ones after it are to
 * come. It shows progress and is not a control: to let people go back to a step, render a
 * `StepperTitle` as a button.
 */
function Stepper({
  value = 0,
  orientation = "horizontal",
  className,
  children,
  ...props
}: React.ComponentProps<"ol"> &
  VariantProps<typeof stepperVariants> & {
    /** The index of the current step. Equal to the number of steps when all are complete. */
    value?: number
  }) {
  const steps = React.Children.toArray(children).filter(React.isValidElement)
  const o = orientation ?? "horizontal"
  return (
    <StepperContext.Provider value={{ value, orientation: o }}>
      <ol
        data-slot="stepper"
        data-orientation={o}
        className={cn(stepperVariants({ orientation: o }), className)}
        {...props}
      >
        {steps.map((step, index) => (
          <StepIndex key={step.key ?? index} index={index} last={index === steps.length - 1}>
            {step}
          </StepIndex>
        ))}
      </ol>
    </StepperContext.Provider>
  )
}

function StepIndex({ index, last, children }: { index: number; last: boolean; children: React.ReactNode }) {
  const { value } = React.useContext(StepperContext)
  const status: StepStatus = index < value ? "complete" : index === value ? "current" : "upcoming"
  return <StepContext.Provider value={{ index, status, last }}>{children}</StepContext.Provider>
}

/** One step. Its status follows the stepper's `value`; pass `status="error"` for a step that failed. */
function StepperItem({
  status: statusProp,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & { status?: StepStatus }) {
  const step = React.useContext(StepContext)
  const status = statusProp ?? step.status
  return (
    <StepContext.Provider value={{ ...step, status }}>
      <li
        data-slot="stepper-item"
        data-status={status}
        aria-current={status === "current" ? "step" : undefined}
        className={cn("pk-stepper-item group/stepper-item relative flex min-w-0", className)}
        {...props}
      >
        {children}
        {step.last ? null : <span data-slot="stepper-separator" aria-hidden="true" className="pk-stepper-separator" />}
      </li>
    </StepContext.Provider>
  )
}

/** The step's mark: its number, a check once complete, a cross when it failed. Children replace it. */
function StepperIndicator({ className, children, ...props }: React.ComponentProps<"span">) {
  const t = useKitStrings()
  const { index, status } = React.useContext(StepContext)
  const mark =
    children ??
    (status === "complete" ? <CheckIcon /> : status === "error" ? <XIcon /> : <span>{index + 1}</span>)
  return (
    <span
      data-slot="stepper-indicator"
      className={cn("pk-stepper-indicator relative z-10 flex shrink-0 items-center justify-center", className)}
      {...props}
    >
      <span aria-hidden="true" className="contents">
        {mark}
      </span>
      {status === "complete" ? <span className="sr-only">{t.stepCompleted}</span> : null}
      {status === "error" ? <span className="sr-only">{t.stepFailed}</span> : null}
    </span>
  )
}

function StepperContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="stepper-content" className={cn("pk-stepper-content flex min-w-0 flex-col", className)} {...props} />
}

function StepperTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="stepper-title" className={cn("pk-stepper-title wrap-break-word", className)} {...props} />
}

function StepperDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="stepper-description" className={cn("pk-stepper-description wrap-break-word", className)} {...props} />
  )
}

export {
  Stepper,
  StepperItem,
  StepperIndicator,
  StepperContent,
  StepperTitle,
  StepperDescription,
  stepperVariants,
  type StepStatus,
}
