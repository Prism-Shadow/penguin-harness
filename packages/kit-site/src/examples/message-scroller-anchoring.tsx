"use client"

import * as React from "react"
import { ArrowUpIcon, MessageCircleDashedIcon, RotateCwIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Markdown,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  ToggleGroup,
  ToggleGroupItem,
  useSwapAnimation,
} from "@prismshadow/penguin-kit"

import { backupStory } from "../blocks/demo-data"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

type AnchorRole = ChatMessage["role"]

// The backup story from demo-data: build-box-02's backup volume filled up and the nightly backup failed.
const b = backupStory

const script: ChatMessage[] = [
  {
    id: "anchor-1-user",
    role: "user",
    text: "Check why the nightly backup on `build-box-02` did not run.",
  },
  {
    id: "anchor-1-assistant",
    role: "assistant",
    text: `The cron entry is still there, but the job exited at ${b.failedAt} with \`${b.error}\`. The backup volume is at 100%.\n\nThe oldest snapshots go back ${b.oldestDays} days, while the retention policy says ${b.retentionDays}. The cleanup step has been failing quietly since the volume was remounted in March.`,
  },
  {
    id: "anchor-2-user",
    role: "user",
    text: `Delete snapshots older than ${b.retentionDays} days.`,
  },
  {
    id: "anchor-2-assistant",
    role: "assistant",
    text: `That removes ${b.oldSnapshots} snapshots and frees ${b.oldGB} GB. Deleting them cannot be undone, so the command is waiting in your approvals list.\n\nOnce you allow it, I will run the cleanup and then start tonight’s backup by hand.`,
  },
  {
    id: "anchor-3-user",
    role: "user",
    text: "Allowed. Make sure the cleanup step fails loudly next time.",
  },
  {
    id: "anchor-3-assistant",
    role: "assistant",
    text: `Done. The cleanup now exits non-zero when it cannot delete a snapshot, and the backup job posts its exit code to the chat.\n\nThe backup finished at ${b.finishedAt} and the volume is at ${b.percentAfterBackup}%.`,
  },
]

/** Two turns are already sent, so the stage shows the anchoring at rest. */
const SEED = 4

export function MessageScrollerAnchoring() {
  const [anchorRole, setAnchorRole] = React.useState<AnchorRole>("user")
  const [count, setCount] = React.useState(SEED)
  const messages = script.slice(0, count)
  const nextMessage = script[count]
  // Going back to the first turns swaps the transcript: the shorter one fades in where the longer
  // one was (DESIGN.md §Motion), instead of the sent turns vanishing.
  const [round, setRound] = React.useState(0)
  const reset = () => {
    if (count === SEED) return
    setCount(SEED)
    setRound((value) => value + 1)
  }
  const contentRef = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(contentRef, round)

  return (
    <div className="relative flex w-full flex-col gap-4">
      <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="border-b">
          <CardTitle>Anchoring turns</CardTitle>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Reset anchored turns"
              disabled={count === SEED}
              onClick={reset}
            >
              <RotateCwIcon />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent ref={contentRef} className="min-h-0 flex-1 overflow-hidden p-0">
          {messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleDashedIcon />
                </EmptyMedia>
                <EmptyTitle>No messages yet</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <MessageScrollerProvider>
              <MessageScroller>
                <MessageScrollerViewport aria-label="Messages, anchoring example">
                  <MessageScrollerContent className="gap-4 p-(--card-spacing)">
                    {messages.map((message) => (
                      <ChatRow
                        key={message.id}
                        message={message}
                        scrollAnchor={message.role === anchorRole}
                      />
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          )}
        </CardContent>
        <CardFooter>
          <ToggleGroup
            aria-label="Scroll anchor role"
            value={[anchorRole]}
            onValueChange={(value) => {
              const next = value[0]
              if (next === "user" || next === "assistant") {
                setAnchorRole(next)
                reset()
              }
            }}
          >
            <ToggleGroupItem value="user">User</ToggleGroupItem>
            <ToggleGroupItem value="assistant">Agent</ToggleGroupItem>
          </ToggleGroup>
          <Button
            type="button"
            size="icon"
            className="ml-auto"
            aria-label="Send message"
            disabled={!nextMessage}
            onClick={() => setCount((value) => Math.min(script.length, value + 1))}
          >
            <ArrowUpIcon />
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}

function ChatRow({
  message,
  scrollAnchor,
  className,
}: {
  message: ChatMessage
  scrollAnchor?: boolean
  className?: string
}) {
  const isUser = message.role === "user"

  return (
    <MessageScrollerItem
      messageId={message.id}
      scrollAnchor={scrollAnchor}
      className={className}
    >
      <Message align={isUser ? "end" : "start"}>
        <MessageContent>
          <Bubble variant={isUser ? "muted" : "ghost"} align={isUser ? "end" : "start"}>
            <BubbleContent>
              <Markdown size="sm">{message.text}</Markdown>
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}
