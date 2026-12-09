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
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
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
} from "@prismshadow/penguin-kit"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

type AnchorRole = ChatMessage["role"]

const script: ChatMessage[] = [
  {
    id: "anchor-1-user",
    role: "user",
    text: "Check why the nightly backup on build-02 did not run.",
  },
  {
    id: "anchor-1-assistant",
    role: "assistant",
    text: "The cron entry is still there, but the job exited at 02:00 with `disk quota exceeded`. The backup volume is at 100%.\n\nThe oldest snapshots go back 94 days, while the retention policy says 30. The cleanup step has been failing quietly since the volume was remounted in March.",
  },
  {
    id: "anchor-2-user",
    role: "user",
    text: "Delete snapshots older than 30 days.",
  },
  {
    id: "anchor-2-assistant",
    role: "assistant",
    text: "That removes 64 snapshots and frees 412 GB. Deleting them cannot be undone, so the command is waiting in your approvals list.\n\nOnce you allow it, I will run the cleanup and then start tonight's backup by hand.",
  },
  {
    id: "anchor-3-user",
    role: "user",
    text: "Allowed. Make sure the cleanup step fails loudly next time.",
  },
  {
    id: "anchor-3-assistant",
    role: "assistant",
    text: "Done. The cleanup now exits non-zero when it cannot delete a snapshot, and the backup job posts its exit code to the session.\n\nThe backup finished at 14:12 and the volume is at 38%.",
  },
]

export function MessageScrollerAnchoring() {
  const [anchorRole, setAnchorRole] = React.useState<AnchorRole>("user")
  const [count, setCount] = React.useState(0)
  const messages = script.slice(0, count)
  const nextMessage = script[count]

  return (
    <div className="relative flex w-full flex-col gap-4">
      <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="border-b">
          <CardTitle>Anchoring turns</CardTitle>
          <CardDescription>
            Choose which role settles near the top edge.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Reset anchored turns"
              disabled={count === 0}
              onClick={() => setCount(0)}
            >
              <RotateCwIcon />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
          {messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleDashedIcon />
                </EmptyMedia>
                <EmptyTitle>No messages yet</EmptyTitle>
                <EmptyDescription>
                  Send the first message to see the selected role anchor.
                </EmptyDescription>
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
                setCount(0)
              }
            }}
          >
            <ToggleGroupItem value="user">User</ToggleGroupItem>
            <ToggleGroupItem value="assistant">Assistant</ToggleGroupItem>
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
      <div className="mx-auto max-w-xs px-0.5 text-center text-xs text-muted-foreground">
        Pick the anchor role, then send messages to compare where turns
        settle.
      </div>
    </div>
  )
}

/** Splits a reply into paragraphs and renders `inline code`. */
function MessageText({ text }: { text: string }) {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => (
      <p key={index} className="whitespace-pre-wrap">
        {paragraph.split(/(`[^`]+`)/).map((piece, pieceIndex) =>
          /^`[^`]+`$/.test(piece) ? (
            <code
              key={pieceIndex}
              className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]"
            >
              {piece.slice(1, -1)}
            </code>
          ) : (
            piece
          )
        )}
      </p>
    ))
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
            <BubbleContent className="space-y-2">
              <MessageText text={message.text} />
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}
