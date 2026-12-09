"use client"

import * as React from "react"
import {
  ArrowUpIcon,
  PaperclipIcon,
  PlusIcon,
  RotateCwIcon,
  ServerIcon,
  TerminalIcon,
} from "lucide-react"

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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Slider,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

type ChatStatus = "ready" | "submitted" | "streaming"

/**
 * Plays a scripted conversation the way a model would: send() appends the next user message,
 * waits a moment, then streams the assistant reply a few characters at a time.
 */
function useScriptedChat(script: ChatMessage[], initialCount = 0) {
  const [count, setCount] = React.useState(initialCount)
  const [streamed, setStreamed] = React.useState(0)
  const [status, setStatus] = React.useState<ChatStatus>("ready")
  const reply = script[count]

  React.useEffect(() => {
    if (status === "submitted") {
      const timeout = setTimeout(() => {
        setStreamed(0)
        setStatus("streaming")
      }, 700)
      return () => clearTimeout(timeout)
    }
    if (status === "streaming" && reply) {
      if (streamed >= reply.text.length) {
        setCount((value) => value + 1)
        setStatus("ready")
        return
      }
      const timeout = setTimeout(() => setStreamed((value) => value + 6), 30)
      return () => clearTimeout(timeout)
    }
  }, [status, streamed, reply])

  const messages =
    status === "streaming" && reply
      ? [...script.slice(0, count), { ...reply, text: reply.text.slice(0, streamed) }]
      : script.slice(0, count)

  return {
    messages,
    status,
    next: script.slice(count).find((message) => message.role === "user"),
    send() {
      if (status !== "ready" || script[count]?.role !== "user") return
      setCount(count + 1)
      setStatus("submitted")
    },
    reset() {
      setCount(initialCount)
      setStatus("ready")
    },
  }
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
    text: "I changed the test to pass `backoffMs: 50` to the uploader directly instead of reading the environment, and left `.env.ci` alone.\n\nThe suite passed 40 runs out of 40 on build-01. The change is on the branch `fix/upload-test-backoff`, ready for review.",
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

const DEFAULT_PEEK = 64

export function MessageScrollerPreviousContext() {
  const chat = useScriptedChat(script, 2)
  const [demoKey, setDemoKey] = React.useState(0)
  const [peek, setPeek] = React.useState(DEFAULT_PEEK)
  const busy = chat.status !== "ready"

  return (
    <MessageScrollerProvider key={demoKey} scrollMargin={24} scrollPreviousItemPeek={peek}>
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Keeping context visible</CardTitle>
            <CardDescription>New turns keep part of the previous reply in view.</CardDescription>
            <CardAction>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Reset session"
                      onClick={() => {
                        chat.reset()
                        setPeek(DEFAULT_PEEK)
                        setDemoKey((key) => key + 1)
                      }}
                      disabled={busy}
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
            <MessageScroller>
              <MessageScrollerViewport aria-label="Messages, previous context example">
                <MessageScrollerContent
                  aria-busy={busy}
                  className="gap-4 p-(--card-spacing)"
                >
                  {chat.messages.map((message) => (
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
          <CardFooter className="flex-col gap-2 border-t-0 bg-transparent">
            <Composer
              next={chat.next}
              status={chat.status}
              onSend={chat.send}
              emptyText="No messages queued. Reset the session."
            >
          <div className="flex w-32 items-center gap-2">
            <span className="w-10 shrink-0 text-xs text-muted-foreground">
              {peek}px
            </span>
            <Slider
              aria-label="Previous reply peek"
              value={[peek]}
              min={64}
              max={128}
              step={1}
              disabled={chat.status !== "ready"}
              onValueChange={(value) => {
                const nextValue = Array.isArray(value) ? value[0] : value
                setPeek(nextValue ?? DEFAULT_PEEK)
              }}
            />
          </div>
            </Composer>
          </CardFooter>
        </Card>
        <div className="mx-auto max-w-sm px-0.5 text-center text-xs text-balance text-muted-foreground">
          Move the slider, then send. The previous reply peeks in above the new turn.
        </div>
      </div>
    </MessageScrollerProvider>
  )
}

function Composer({
  next,
  status,
  onSend,
  emptyText,
  children,
}: {
  next: ChatMessage | undefined
  status: ChatStatus
  onSend: () => void
  emptyText: string
  children?: React.ReactNode
}) {
  const busy = status !== "ready"

  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault()
        if (next && !busy) onSend()
      }}
    >
      <InputGroup className="rounded-2xl border-transparent bg-input-fill/40 shadow-none dark:bg-input-fill/50">
        {/* The demo is read only: the box shows the next scripted message. */}
        <div className="h-14 w-full px-3 py-2.5 text-sm">
          <span
            className="line-clamp-2 opacity-60 data-[status=ready]:opacity-100"
            data-status={status}
          >
            {next ? next.text : <span className="text-muted-foreground">{emptyText}</span>}
          </span>
        </div>
        <InputGroupAddon align="block-end" className="pt-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <InputGroupButton
                  aria-label="Add context"
                  type="button"
                  size="icon-sm"
                  variant="outline"
                />
              }
            >
              <PlusIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-48">
              <DropdownMenuItem>
                <PaperclipIcon />
                Attach files
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <ServerIcon />
                Choose machine
              </DropdownMenuItem>
              <DropdownMenuItem>
                <TerminalIcon />
                Add command output
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {children}
          <InputGroupButton
            type="submit"
            variant="default"
            size="icon-sm"
            disabled={!next || busy}
            className="ml-auto"
            aria-label="Send"
          >
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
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
