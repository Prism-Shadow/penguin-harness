"use client"

import * as React from "react"
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  CircleStopIcon,
  CircleXIcon,
  Loader2Icon,
  ShieldQuestionIcon,
} from "lucide-react"
import { useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "./code-block"
import { useKitStrings } from "./kit-provider"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceHeadRowContext,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
  useTraceStickyHead,
} from "./trace"

/**
 * The AI SDK's tool-part states, so `state={part.state}` passes straight through, plus
 * `output-cancelled`: the person stopped this one call while it ran, and the run went on; and
 * `output-exited`: the call did its work, but the command it ran ended with a code other than 0.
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
  | "output-exited"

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
function ToolStatusIcon({ className, ref, ...props }: React.ComponentProps<"span">) {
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
      case "output-exited":
        return [<CircleAlertIcon key="i" />, t.toolExited]
      default:
        return [<CircleCheckIcon key="i" />, t.toolCompleted]
    }
  })()
  // A new state's mark (the spinner settling into a check, say) fades in over the old one's place.
  const iconRef = React.useRef<HTMLSpanElement>(null)
  useSwapAnimation(iconRef, icon.type)
  const composedRef = useComposedRefs(iconRef, ref)
  return (
    <>
      <TraceIcon
        ref={composedRef}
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

/** The argument that says what a call acts on, in the order tools most often name it. */
const TARGET_KEYS: [key: string, code: boolean][] = [
  ["path", true],
  ["file_path", true],
  ["filePath", true],
  ["file", true],
  ["command", true],
  ["cmd", true],
  ["url", true],
  ["query", false],
  ["q", false],
  ["pattern", true],
]

/**
 * What a call acts on, read from its input: the path, the command, the URL or the query, with
 * whether it is set in the code face. Nothing when the input names none of them.
 */
function toolTargetOf(input: unknown): { value: string; code: boolean } | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const record = input as Record<string, unknown>
  for (const [key, code] of TARGET_KEYS) {
    const value = record[key]
    if (typeof value === "string" && value.trim() !== "") return { value: value.replace(/\s+/g, " ").trim(), code }
  }
  return undefined
}

/** A tool id as words: `web_search` reads "Web search". A name with a space or a capital is kept. */
function toolNameOf(id: string) {
  if (/[\sA-Z]/.test(id) || !/[_-]/.test(id)) return id
  const words = id.replace(/[_-]+/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// Running states shimmer the title; an error turns the mark destructive. The action's own line
// keeps the figures and the chevron in the list's column.
/**
 * The line: the state's mark, then `ToolTitle` (the tool's name, a word or two), `ToolTarget` (the
 * path, command or query it acts on; the part that truncates) and `ToolMeta` (the duration, a
 * count) at the row's end. A `ToolAction` child is drawn on its own line under the row, outside the
 * line's button.
 *
 * It also takes AI SDK Elements' props: `type` (`tool-web_search`, or `dynamic-tool` with
 * `toolName`) names the call when there is no `title` and no children, and `state` sets the call's
 * state when the root has none. Pass the part's `input` too and the line shows what the call acts
 * on (its `path`, `command`, `url` or `query`) after the name.
 */
function ToolHeader({
  className,
  children,
  type,
  toolName,
  title,
  input,
  state: stateProp,
  ...props
}: Omit<React.ComponentProps<typeof TraceCollapsibleTrigger>, "type" | "title"> & {
  type?: ToolType
  toolName?: string
  title?: React.ReactNode
  /** The call's input (AI SDK `part.input`): its target is shown when the line has no children. */
  input?: unknown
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
  const id = type === "dynamic-tool" ? toolName : type ? type.split("-").slice(1).join("-") : undefined
  const name = title ?? (id ? toolNameOf(id) : undefined)
  const target = toolTargetOf(input)
  const head = useTraceStickyHead()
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
        {line.length > 0 ? (
          line
        ) : (
          <>
            {name != null && name !== "" ? <ToolTitle>{name}</ToolTitle> : null}
            {target ? <ToolTarget code={target.code}>{target.value}</ToolTarget> : null}
          </>
        )}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
  return (
    <ToolContext.Provider value={context}>
      {actions.length > 0 ? (
        <TraceHeadRowContext.Provider value={true}>
          <div data-slot="tool-header-row" className="pk-tool-header-row flex min-w-0 flex-col" {...head}>
            {trigger}
            {actions}
          </div>
        </TraceHeadRowContext.Provider>
      ) : (
        trigger
      )}
    </ToolContext.Provider>
  )
}

/**
 * Controls for the call, such as Cancel while it runs or Retry after it failed. Put it inside
 * ToolHeader; it sits on its own line under the row, outside the line's button. Use small buttons
 * (`size="xs"`).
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

/** The tool's name as a word or two, in the UI face ("Read", "Ran", "Web search"). */
function ToolTitle(props: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle data-slot="tool-title" {...props} />
}

/**
 * What the call acts on, after the name: a path, a command, a query, or the call's description.
 * It takes the free space of the row. `code` sets a path or command in the code face and cuts it
 * in the middle, so the file name survives; the full text is the title while it is cut.
 */
function ToolTarget(props: React.ComponentProps<typeof TraceTarget>) {
  return <TraceTarget data-slot="tool-target" {...props} />
}

/** The call's figures at the row's end: the duration, a count, `+12 −3`. One column down a list. */
function ToolMeta(props: React.ComponentProps<typeof TraceMeta>) {
  return <TraceMeta data-slot="tool-meta" {...props} />
}

/** A short muted fact right after the title. A duration or a count goes in `ToolMeta`. */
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

/**
 * The one code well of a tool call: the nested code surface with its label and a copy button in
 * the well's own header, as the transcript's code blocks have. Capped at twelve lines, it ends on
 * a whole line and fades where more is below.
 */
function ToolWell({
  label,
  text,
  destructive,
  children,
}: {
  label: string
  text: string
  destructive?: boolean
  /** How the text is drawn (say, with its links); the copy button still copies `text`. */
  children?: React.ReactNode
}) {
  return (
    <CodeBlock size="sm" variant={destructive ? "destructive" : "default"} className="pk-tool-well">
      <CodeBlockHeader>
        <CodeBlockTitle>{label}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={text} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent wrap>{children ?? text}</CodeBlockContent>
    </CodeBlock>
  )
}

/** A value an input row can show on one line: text, a number, a flag. */
function isPlain(value: unknown): value is string | number | boolean | null {
  return value === null || ["string", "number", "boolean"].includes(typeof value)
}

/** An input whose every value is plain reads as rows; anything deeper stays JSON. */
function plainEntries(input: unknown): [string, string | number | boolean | null][] | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined
  const entries = Object.entries(input as Record<string, unknown>)
  if (entries.length === 0 || !entries.every(([, value]) => isPlain(value))) return undefined
  return entries as [string, string | number | boolean | null][]
}

function ToolSection({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label?: string }) {
  return (
    <div className={cn("pk-tool-section flex min-w-0 flex-col", className)} {...props}>
      {label ? <div className="pk-tool-section-label">{label}</div> : null}
      {children}
    </div>
  )
}

/**
 * One parameter as a row: its name, then its value. `code` (the default for a string child) sets
 * the value in the code face: a path, a command. Put the rows inside `ToolInput`; a value can be
 * any node (a link, a Diff, a code block of its own).
 */
function ToolParameter({
  label,
  code,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  label: React.ReactNode
  code?: boolean
  children?: React.ReactNode
}) {
  const mono = code ?? (typeof children === "string" || typeof children === "number")
  return (
    <div
      data-slot="tool-parameter"
      role="listitem"
      className={cn("pk-tool-parameter col-span-full grid min-w-0 grid-cols-subgrid", className)}
      {...props}
    >
      <span data-slot="tool-parameter-label" className="pk-tool-parameter-label min-w-0 wrap-break-word">
        {label}
      </span>
      <span
        data-slot="tool-parameter-value"
        className={cn("pk-tool-parameter-value min-w-0 wrap-anywhere whitespace-pre-wrap", mono && "font-mono")}
      >
        {children}
      </span>
    </div>
  )
}

/**
 * The call's parameters. Give it `ToolParameter` rows as children to show them your way (a path
 * line, a shell line, a Diff). With `input` instead: an object of plain values reads as one row
 * per key, a React element is shown as is, and anything else is JSON in the tool's code well.
 */
function ToolInput({
  input,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { input?: unknown }) {
  const t = useKitStrings()
  const entries = children === undefined ? plainEntries(input) : undefined
  const rows =
    children !== undefined &&
    React.Children.toArray(children).every((child) => React.isValidElement(child) && child.type === ToolParameter)
  if (children === undefined && !entries && !React.isValidElement(input)) {
    return (
      <ToolSection data-slot="tool-input" className={className} {...props}>
        <ToolWell label={t.toolParameters} text={stringify(input)} />
      </ToolSection>
    )
  }
  return (
    <ToolSection data-slot="tool-input" label={t.toolParameters} className={className} {...props}>
      {entries ? (
        <div data-slot="tool-parameters" role="list" className="pk-tool-parameters grid min-w-0">
          {entries.map(([key, value]) => (
            <ToolParameter key={key} label={key}>
              {String(value)}
            </ToolParameter>
          ))}
        </div>
      ) : rows ? (
        <div data-slot="tool-parameters" role="list" className="pk-tool-parameters grid min-w-0">
          {children}
        </div>
      ) : (
        (children ?? (input as React.ReactElement))
      )}
    </ToolSection>
  )
}

/**
 * The call's result. `errorText` shows in the tool's code well under "Failed"; `output` shows as
 * text in the same well (objects as JSON; a React element as is, as AI SDK Elements does), or
 * pass children to render it your way (a diff, an image, a table). `display` draws a text output
 * differently inside the same well (its web addresses as links, say) while copy keeps the text.
 */
function ToolOutput({
  output,
  errorText,
  display,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  output?: unknown
  errorText?: string
  display?: React.ReactNode
}) {
  const t = useKitStrings()
  if (children === undefined && output === undefined && !errorText) return null
  if (errorText) {
    return (
      <ToolSection data-slot="tool-output" className={className} {...props}>
        <ToolWell label={t.toolError} text={errorText} destructive />
      </ToolSection>
    )
  }
  if (children === undefined && !React.isValidElement(output)) {
    return (
      <ToolSection data-slot="tool-output" className={className} {...props}>
        <ToolWell label={t.toolResult} text={stringify(output)}>
          {display}
        </ToolWell>
      </ToolSection>
    )
  }
  return (
    <ToolSection data-slot="tool-output" label={t.toolResult} className={className} {...props}>
      {children ?? (output as React.ReactElement)}
    </ToolSection>
  )
}

export {
  Tool,
  ToolHeader,
  ToolAction,
  ToolStatusIcon,
  ToolTitle,
  ToolTarget,
  ToolMeta,
  ToolDescription,
  ToolContent,
  ToolInput,
  ToolParameter,
  ToolOutput,
  useToolState,
  type ToolState,
  type ToolType,
}
