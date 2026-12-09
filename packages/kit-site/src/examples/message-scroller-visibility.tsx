"use client"

import * as React from "react"

import {
  Bubble,
  BubbleContent,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useMessageScroller,
  useMessageScrollerVisibility,
} from "@prismshadow/penguin-kit"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

const script: ChatMessage[] = [
  {
    id: "turn-1-user",
    role: "user",
    text: "The upload test fails about one run in five on CI. Can you find out why?",
  },
  {
    id: "turn-1-assistant",
    role: "assistant",
    text: "I ran the upload suite 40 times on build-01 and it failed 7 times, always in `resumes after a dropped connection`.\n\nThe test drops the connection after 200 ms and expects the retry to start within a second. On CI the retry waits for the full backoff, which starts at 1.5 seconds, so the assertion times out before the retry begins.",
  },
  {
    id: "turn-2-user",
    role: "user",
    text: "Why only on CI? It passes every time on my laptop.",
  },
  {
    id: "turn-2-assistant",
    role: "assistant",
    text: "CI loads `.env.ci`, which sets `UPLOAD_BACKOFF_MS` to the production value. Your laptop loads `.env.local`, which sets it to 100.\n\nSo the test is not flaky in the usual sense. It depends on an environment value it never sets itself, and CI picks one that is too slow for its timeout.",
  },
  {
    id: "turn-3-user",
    role: "user",
    text: "Fix it so the test doesn't depend on the environment.",
  },
  {
    id: "turn-3-assistant",
    role: "assistant",
    text: "I changed the test to pass `backoffMs: 50` to the uploader directly instead of reading the environment, and left `.env.ci` alone.\n\nThe suite passed 40 runs out of 40 on build-01. The change is on the branch `fix/upload-test-backoff`, ready for review.\n\nBefore you merge, compare the retry timing in the new test with the backoff in `.env.ci`. The test no longer reads that file, so a later change to the production backoff will not show up here, which is what you want, but it also means this test stops catching a backoff that is far too slow.\n\nIf that matters, I can add a separate check that reads `.env.ci` and fails when the first retry would start later than two seconds. It would run in a few milliseconds and keep the two concerns apart.",
  },
  {
    id: "turn-4-user",
    role: "user",
    text: "Open a pull request and ask Mia to review it.",
  },
  {
    id: "turn-4-assistant",
    role: "assistant",
    text: "Opening the pull request pushes to GitHub, so `gh pr create` is waiting in your approvals list.\n\nOnce you allow it, I will open the pull request with the 40 test runs attached and request a review from Mia.",
  },
]

const prompts = script.filter((message) => message.role === "user")

export function MessageScrollerVisibility() {
  return (
    <MessageScrollerProvider scrollMargin={12}>
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Transcript outline</CardTitle>
            <CardDescription>Track the turn you are reading.</CardDescription>
            <CardAction>
              <TranscriptOutline />
            </CardAction>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
            <MessageScroller>
              <MessageScrollerViewport aria-label="Messages, visibility example">
                <MessageScrollerContent className="gap-4 p-(--card-spacing)">
                  {script.map((message) => (
                    <ChatRow
                      key={message.id}
                      message={message}
                      scrollAnchor={message.role === "user"}
                    />
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </CardContent>
        </Card>
        <div className="mx-auto max-w-sm px-0.5 text-center text-xs text-muted-foreground">
          Open the outline to jump between turns as you read.
        </div>
      </div>
    </MessageScrollerProvider>
  )
}

function TranscriptOutline() {
  const { scrollToMessage } = useMessageScroller()
  // The anchored turn nearest the top of the viewport.
  const { currentAnchorId } = useMessageScrollerVisibility()
  // The current marker is measured once the transcript lays out, after the first paint. Color
  // changes animate only after the reader acts, so that first measurement does not fade in on load.
  const [interacted, setInteracted] = React.useState(false)
  React.useEffect(() => {
    const events = ["wheel", "pointerdown", "keydown", "touchstart"] as const
    const on = () => setInteracted(true)
    for (const e of events) window.addEventListener(e, on, { once: true, passive: true })
    return () => {
      for (const e of events) window.removeEventListener(e, on)
    }
  }, [])

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={100}
        aria-label="Open transcript outline"
        className="flex size-8 flex-col items-center justify-center gap-1 rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {prompts.map((message) => (
          <span
            key={message.id}
            data-current={message.id === currentAnchorId}
            className={cn(
              "h-0.5 w-4 rounded-full bg-muted-foreground/40 data-[current=true]:bg-foreground",
              interacted && "transition-colors"
            )}
          />
        ))}
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-0.5 p-1">
        {prompts.map((message) => (
          <button
            key={message.id}
            type="button"
            aria-current={message.id === currentAnchorId ? "location" : undefined}
            className="flex min-h-7 items-center rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-highlight focus-visible:bg-highlight aria-[current=location]:bg-highlight aria-[current=location]:font-medium"
            onClick={() =>
              scrollToMessage(message.id, { align: "start", behavior: "smooth" })
            }
          >
            <span className="line-clamp-1 min-w-0" title={message.text}>
              {message.text}
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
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
