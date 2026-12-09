"use client"

import * as React from "react"
import {
  CircleCheckIcon,
  CircleSlashIcon,
  CircleXIcon,
  Loader2Icon,
  ShieldQuestionIcon,
} from "lucide-react"
import { cn } from "../lib/utils"

import { CodeBlock, CodeBlockContent } from "./code-block"
import { useKitStrings } from "./kit-provider"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "./trace"

/** The AI SDK's tool-part states, so `state={part.state}` passes straight through. */
type ToolState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied"

const ToolContext = React.createContext<{ state: ToolState }>({ state: "output-available" })

function useToolState() {
  return React.useContext(ToolContext).state
}

/** A tool call: one Trace line from input to output that expands to its parameters and result. */
function Tool({
  state = "output-available",
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsible> & { state?: ToolState }) {
  const context = React.useMemo(() => ({ state }), [state])
  return (
    <ToolContext.Provider value={context}>
      <TraceCollapsible
        data-slot="tool"
        data-state={state}
        className={cn("pk-tool", className)}
        {...props}
      />
    </ToolContext.Provider>
  )
}

function toolLineStatus(state: ToolState) {
  switch (state) {
    case "input-streaming":
    case "input-available":
    case "approval-responded":
      return "running" as const
    case "output-error":
      return "error" as const
    default:
      return undefined
  }
}

/**
 * The state's mark, named for screen readers: a spinner while the call runs, a shield while it
 * waits on a person, a check, a cross or a slash once settled. Use it in a header of your own.
 */
function ToolStatusIcon({ className, ...props }: React.ComponentProps<"span">) {
  const t = useKitStrings()
  const state = useToolState()
  const [icon, label] = (() => {
    switch (state) {
      case "input-streaming":
        return [<Loader2Icon key="i" className="animate-spin" />, t.toolPending]
      case "input-available":
        return [<Loader2Icon key="i" className="animate-spin" />, t.toolRunning]
      case "approval-requested":
        return [<ShieldQuestionIcon key="i" />, t.toolAwaitingApproval]
      case "approval-responded":
        return [<Loader2Icon key="i" className="animate-spin" />, t.toolApproved]
      case "output-error":
        return [<CircleXIcon key="i" />, t.toolError]
      case "output-denied":
        return [<CircleSlashIcon key="i" />, t.toolDenied]
      default:
        return [<CircleCheckIcon key="i" />, t.toolCompleted]
    }
  })()
  return (
    <>
      <TraceIcon
        data-slot="tool-status-icon"
        data-state={state}
        className={cn("pk-tool-status-icon", className)}
        {...props}
      >
        {icon}
      </TraceIcon>
      <span className="sr-only">{label}</span>
    </>
  )
}

/**
 * The line: the state's mark, then your `ToolTitle` and `ToolDescription`. Running states
 * shimmer the title; an error turns it to ink and the mark destructive.
 */
function ToolHeader({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const state = useToolState()
  return (
    <TraceCollapsibleTrigger
      data-slot="tool-header"
      className={cn("pk-tool-header", className)}
      {...props}
    >
      <TraceLine status={toolLineStatus(state)}>
        <ToolStatusIcon />
        {children}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

/** What the call did, in words ("Ran git status", "Read app/page.tsx"). */
function ToolTitle(props: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle data-slot="tool-title" {...props} />
}

/** A short fact after the title: the duration, a count. */
function ToolDescription(props: React.ComponentProps<typeof TraceDescription>) {
  return <TraceDescription data-slot="tool-description" {...props} />
}

function ToolContent({
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent
      data-slot="tool-content"
      className={cn("pk-tool-content flex flex-col", className)}
      {...props}
    />
  )
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function ToolSection({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label: string }) {
  return (
    <div className={cn("pk-tool-section flex min-w-0 flex-col", className)} {...props}>
      <div className="pk-tool-section-label">{label}</div>
      {children}
    </div>
  )
}

/** The call's parameters: `input` as JSON in a small code block, or your own children. */
function ToolInput({
  input,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { input?: unknown }) {
  const t = useKitStrings()
  return (
    <ToolSection data-slot="tool-input" label={t.toolParameters} className={className} {...props}>
      {children ?? (
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {stringify(input)}
          </CodeBlockContent>
        </CodeBlock>
      )}
    </ToolSection>
  )
}

/**
 * The call's result. `errorText` shows in a failed code block; `output` shows as text (objects
 * as JSON), or pass children to render it your way (a diff, an image, a table).
 */
function ToolOutput({
  output,
  errorText,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { output?: unknown; errorText?: string }) {
  const t = useKitStrings()
  if (children === undefined && output === undefined && !errorText) return null
  return (
    <ToolSection
      data-slot="tool-output"
      label={errorText ? t.toolError : t.toolResult}
      className={className}
      {...props}
    >
      {errorText ? (
        <CodeBlock size="sm" variant="destructive">
          <CodeBlockContent wrap className="max-h-64">
            {errorText}
          </CodeBlockContent>
        </CodeBlock>
      ) : (
        (children ?? (
          <CodeBlock size="sm">
            <CodeBlockContent wrap className="max-h-64">
              {stringify(output)}
            </CodeBlockContent>
          </CodeBlock>
        ))
      )}
    </ToolSection>
  )
}

export {
  Tool,
  ToolHeader,
  ToolStatusIcon,
  ToolTitle,
  ToolDescription,
  ToolContent,
  ToolInput,
  ToolOutput,
  useToolState,
  type ToolState,
}
