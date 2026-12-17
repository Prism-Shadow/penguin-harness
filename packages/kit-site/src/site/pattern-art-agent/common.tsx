import * as React from "react"
import {
  AgentAvatar,
  Bubble,
  BubbleContent,
  cn,
  Message,
  MessageContent,
  MessageHeader,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputStatus,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit"

import { useT } from "../pattern-art"

/**
 * Parts shared by the Agent group's pictures (src/site/pattern-art-agent): a conversation's turns,
 * the frame they sit in, and the switcher stage of a hero with states. Built from kit components;
 * copy in both languages, as in pattern-art.tsx.
 */

export { useT }

/** The person's turn: a muted bubble at the end, as in MessageScroller's demo. */
export function UserSays({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <Message align="end" className={className}>
      <MessageContent>
        <Bubble variant="muted" align="end">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

/** The agent's prose: no bubble, at the start. `byline` adds its name and model above it. */
export function AgentSays({
  children,
  byline,
  className,
}: {
  children: React.ReactNode
  byline?: boolean
  className?: string
}) {
  return (
    <Message className={className}>
      <MessageContent>
        {byline ? <AgentByline /> : null}
        <Bubble variant="ghost">
          <BubbleContent className="flex flex-col gap-2">{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

/** The agent's name and model, above its reply. */
export function AgentByline({ className }: { className?: string }) {
  return (
    <MessageHeader className={cn("text-muted-foreground gap-1.5 text-xs", className)}>
      <AgentAvatar id="fixer" size={20} />
      <span className="text-foreground font-medium">Fixer</span>
      <span>Claude Opus 5.5</span>
    </MessageHeader>
  )
}

/** A card the pictures draw a conversation or a panel in. */
export function Pane({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("bg-card relative w-full overflow-hidden rounded-lg border text-xs", className)}>{children}</div>
  )
}

/** Inline code in the code face, as DESIGN.md §Typography asks for a command or path in UI text. */
export function C({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono" lang="en">
      {children}
    </code>
  )
}

/**
 * A hero with states: a switcher at the top, every state in one grid cell so the stage keeps the
 * tallest state's height and centres the one it shows (DESIGN.md §Density and spacing).
 */
export function StateStage<Id extends string>({
  states,
  label,
  render,
  initial,
  width = "max-w-md",
  caption,
}: {
  states: { id: Id; label: string }[]
  label: string
  render: Record<Id, React.ReactNode>
  initial?: Id
  width?: string
  /** One line under the stage for each state: what the state is for, when the tab alone doesn't say. */
  caption?: Partial<Record<Id, React.ReactNode>>
}) {
  const [state, setState] = React.useState<Id>(initial ?? states[0].id)
  return (
    <div className="flex w-full flex-col items-center gap-6 self-start">
      <Segmented
        size="sm"
        value={state}
        onValueChange={(v) => setState(v as Id)}
        aria-label={label}
        className="max-w-full auto-cols-auto overflow-x-auto"
      >
        {states.map((s) => (
          <SegmentedItem key={s.id} value={s.id} className="shrink-0 whitespace-nowrap">
            {s.label}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className={cn("grid w-full", width)}>
        {states.map((s) => (
          <div
            key={s.id}
            className={cn(
              "col-start-1 row-start-1 flex min-w-0 flex-col justify-center gap-3",
              s.id !== state && "invisible",
            )}
            inert={s.id !== state}
            aria-hidden={s.id !== state || undefined}
          >
            {render[s.id]}
          </div>
        ))}
      </div>
      {caption ? (
        <div className={cn("grid w-full text-center", width)}>
          {states.map((s) => (
            <p
              key={s.id}
              className={cn(
                "text-muted-foreground col-start-1 row-start-1 text-sm break-keep text-pretty",
                s.id !== state && "invisible",
              )}
              aria-hidden={s.id !== state || undefined}
            >
              {caption[s.id]}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** The composer, drawn still: a line of text or a placeholder, its toolbar, and the send or stop button. */
export function Composer({
  text,
  placeholder,
  tools,
  toolsClassName,
  end,
  status = "ready",
  className,
}: {
  text?: string
  placeholder?: string
  /** Controls at the start of the toolbar. */
  tools?: React.ReactNode
  /** Classes for the toolbar's tools box (e.g. `min-w-fit`, so a name in it is never clipped). */
  toolsClassName?: string
  /** Anything before the send button at the end of the toolbar (a cost, a context ring). */
  end?: React.ReactNode
  status?: PromptInputStatus
  className?: string
}) {
  const t = useT()
  return (
    <PromptInput className={cn("w-full", className)} onSubmit={() => {}}>
      <PromptInputBody>
        <PromptInputTextarea
          readOnly
          tabIndex={-1}
          rows={1}
          className="min-h-10 text-sm"
          value={text ?? ""}
          placeholder={placeholder ?? t("Ask the agent…", "让 Agent 做点什么…")}
        />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools className={toolsClassName}>{tools}</PromptInputTools>
        {end}
        <PromptInputSubmit status={status} tabIndex={-1} />
      </PromptInputFooter>
    </PromptInput>
  )
}
