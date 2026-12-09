"use client"

import * as React from "react"
import { RotateCwIcon } from "lucide-react"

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
  Marker,
  MarkerContent,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

const history: ChatMessage[] = [
  { id: "hist-1-user", role: "user", text: "Summarize what happened with the export queue this morning." },
  {
    id: "hist-1-assistant",
    role: "assistant",
    text: "The export worker started backing up at 09:42 UTC. The retry queue crossed its warning threshold at 09:51 and paged the on-call channel.\n\nExports for large workspaces ran about 12 minutes behind. Nothing customer-facing outside exports was affected.",
  },
  { id: "hist-2-user", role: "user", text: "Was checkout affected?" },
  {
    id: "hist-2-assistant",
    role: "assistant",
    text: "No. Payment authorization, order creation and confirmation emails stayed inside their normal latency.\n\nThe only metric out of range was the export queue depth.",
  },
  { id: "hist-3-user", role: "user", text: "What changed in the last deploy?" },
  {
    id: "hist-3-assistant",
    role: "assistant",
    text: "Only the export worker. The deploy moved large CSV jobs onto the shared retry policy, so each failed attempt held a worker slot longer than before.\n\nThe deploy did not touch checkout, pricing or billing.",
  },
  { id: "hist-4-user", role: "user", text: "Do we need to roll back?" },
  {
    id: "hist-4-assistant",
    role: "assistant",
    text: "Not yet. Queue depth is falling since retry concurrency was lowered, and the oldest pending job is under five minutes old.\n\nThe rollback is prepared on build-01 if the queue starts climbing again.",
  },
  { id: "hist-5-user", role: "user", text: "Keep watching for anything customers can see." },
  {
    id: "hist-5-assistant",
    role: "assistant",
    text: "I will watch the queue and the support tags for another 15 minutes: export failures, delayed downloads and any thread that mentions missing reports.\n\nIf those stay quiet through the next batch window, this can close as an internal degradation.",
  },
]

const INITIAL_VISIBLE_COUNT = 5

export function MessageScrollerLoadHistory() {
  const [demoKey, setDemoKey] = React.useState(0)
  const [visibleCount, setVisibleCount] = React.useState(INITIAL_VISIBLE_COUNT)
  const visibleMessages = history.slice(-visibleCount)
  const canLoadHistory = visibleCount < history.length

  return (
    <MessageScrollerProvider>
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Load history</CardTitle>
            <CardDescription>Prepended messages keep your place.</CardDescription>
            <CardAction>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Reset loaded messages"
                      disabled={visibleCount === INITIAL_VISIBLE_COUNT}
                      onClick={() => {
                        setVisibleCount(INITIAL_VISIBLE_COUNT)
                        setDemoKey((key) => key + 1)
                      }}
                    />
                  }
                >
                  <RotateCwIcon />
                </TooltipTrigger>
                <TooltipContent>Reset</TooltipContent>
              </Tooltip>
            </CardAction>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
            <MessageScroller key={demoKey}>
              <MessageScrollerViewport aria-label="Messages, load history example">
                <MessageScrollerContent className="gap-4 p-(--card-spacing)">
                  {visibleMessages.map((message) => (
                    <ChatRow key={message.id} message={message} />
                  ))}
                  <MessageScrollerItem scrollAnchor={false}>
                    <Marker variant="separator">
                      <MarkerContent>Latest message</MarkerContent>
                    </Marker>
                  </MessageScrollerItem>
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </CardContent>
          <CardFooter className="flex flex-col items-center gap-2 border-t">
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={!canLoadHistory}
              onClick={() => {
                setVisibleCount(history.length)
                toast("History loaded", {
                  description: "Scroll up to see earlier messages.",
                })
              }}
            >
              {canLoadHistory ? "Load history" : "History loaded"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Earlier messages load above without moving what you are reading.
            </p>
          </CardFooter>
        </Card>
      </div>
    </MessageScrollerProvider>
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
