"use client"

import * as React from "react"
import {
  CircleCheckIcon,
  CircleSlashIcon,
  CircleStopIcon,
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

/**
 * The AI SDK's tool-part states, so `state={part.state}` passes straight through, plus
 * `output-cancelled`: the person stopped this one call while it ran, and the run went on.
 */
type ToolState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied"
  | "output-cancelled"

const ToolContext = React.createContext<{
  state: ToolState
  reportState?: (state: ToolState | undefined) => void
}>({ state: "output-available" })

function useToolState() {
  return React.useContext(ToolContext).state
}

/**
 * A tool call: one Trace line from input to output that expands to its parameters and result.
 * The state goes on the root (`<Tool state={part.state}>`) or, as in AI SDK Elements, on the
 * header (`<ToolHeader type={part.type} state={part.state} />`); the root's wins.
 */
function Tool({
  state: stateProp,
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsible> & { state?: ToolState }) {
  const [reported, setReported] = React.useState<ToolState | undefined>(undefined)
  const state = stateProp ?? reported ?? "output-available"
  const context = React.useMemo(() => ({ state, reportState: setReported }), [state])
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
 * waits on a person, a check, a cross, a slash or a stop mark once settled. Use it in a header of
 * your own.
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
      case "output-cancelled":
        return [<CircleStopIcon key="i" />, t.toolCancelled]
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

/** The AI SDK part type of a tool call: `tool-<name>`, or `dynamic-tool` with a `toolName`. */
type ToolType = `tool-${string}` | "dynamic-tool"

/**
 * The line: the state's mark, then your `ToolTitle` and `ToolDescription`. Running states
 * shimmer the title; an error turns it to ink and the mark destructive. A `ToolAction` child is
 * drawn after the line, outside it, since a button cannot sit inside the line's button.
 *
 * It also takes AI SDK Elements' props: `type` (`tool-web_search`, or `dynamic-tool` with
 * `toolName`) names the call when there is no `title` and no children, and `state` sets the
 * call's state when the root has none.
 */
function ToolHeader({
  className,
  children,
  type,
  toolName,
  title,
  state: stateProp,
  ...props
}: Omit<React.ComponentProps<typeof TraceCollapsibleTrigger>, "type" | "title"> & {
  type?: ToolType
  toolName?: string
  title?: React.ReactNode
  state?: ToolState
}) {
  const parent = React.useContext(ToolContext)
  const { reportState } = parent
  React.useLayoutEffect(() => {
    if (!stateProp || !reportState) return
    reportState(stateProp)
    return () => reportState(undefined)
  }, [stateProp, reportState])
  const state = reportState ? parent.state : (stateProp ?? parent.state)
  const context = React.useMemo(() => ({ ...parent, state }), [parent, state])
  const name =
    title ?? (type === "dynamic-tool" ? toolName : type ? type.split("-").slice(1).join("-") : undefined)
  const line: React.ReactNode[] = []
  const actions: React.ReactNode[] = []
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type === ToolAction) actions.push(child)
    else if (child != null && typeof child !== "boolean") line.push(child)
  })
  const trigger = (
    <TraceCollapsibleTrigger
      data-slot="tool-header"
      className={cn("pk-tool-header", actions.length > 0 && "min-w-0", className)}
      {...props}
    >
      <TraceLine status={toolLineStatus(state)}>
        <ToolStatusIcon />
        {line.length > 0 ? line : name != null && name !== "" ? <ToolTitle>{name}</ToolTitle> : null}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
  return (
    <ToolContext.Provider value={context}>
      {actions.length > 0 ? (
        <div data-slot="tool-header-row" className="pk-tool-header-row flex min-w-0 items-center">
          {trigger}
          {actions}
        </div>
      ) : (
        trigger
      )}
    </ToolContext.Provider>
  )
}

/**
 * Controls beside the call's line, such as Cancel while it runs or Retry after it failed. Put it
 * inside ToolHeader; it sits outside the line's button.
 */
function ToolAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-action"
      className={cn("pk-tool-action flex shrink-0 items-center", className)}
      {...props}
    />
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

/** A React element is shown as is; anything else as text, objects as JSON. */
function ToolValue({ value }: { value: unknown }) {
  if (React.isValidElement(value)) return value
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-64">
        {stringify(value)}
      </CodeBlockContent>
    </CodeBlock>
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

/** The call's parameters: `input` as JSON in a small code block (a React element as is), or your own children. */
function ToolInput({
  input,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { input?: unknown }) {
  const t = useKitStrings()
  return (
    <ToolSection data-slot="tool-input" label={t.toolParameters} className={className} {...props}>
      {children ?? <ToolValue value={input} />}
    </ToolSection>
  )
}

/**
 * The call's result. `errorText` shows in a failed code block; `output` shows as text (objects
 * as JSON, a React element as is, as AI SDK Elements does), or pass children to render it your
 * way (a diff, an image, a table).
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
        (children ?? <ToolValue value={output} />)
      )}
    </ToolSection>
  )
}

export {
  Tool,
  ToolHeader,
  ToolAction,
  ToolStatusIcon,
  ToolTitle,
  ToolDescription,
  ToolContent,
  ToolInput,
  ToolOutput,
  useToolState,
  type ToolState,
  type ToolType,
}
