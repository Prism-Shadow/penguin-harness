"use client"

import * as React from "react"
import {
  ArrowUpIcon,
  MessageCircleIcon,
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
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  Markdown,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSwapAnimation,
} from "@prismshadow/penguin-kit"

import { sessionChanges, sessions, uploadStory } from "../blocks/demo-data"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
  /** The reply is still arriving. */
  streaming?: boolean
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
      ? [...script.slice(0, count), { ...reply, text: reply.text.slice(0, streamed), streaming: true }]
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
    // A reset starts an empty session, whatever the demo opened on.
    reset() {
      setCount(initialCount)
      setStatus("ready")
    },
  }
}

// The upload story from demo-data: how often it fails, the check that reruns it, and the pull request that fixes it.
const { failsOneIn, check, pr } = uploadStory
const failures = check.runs / failsOneIn
const changed = sessionChanges(sessions.uploadTest).files

const script: ChatMessage[] = [
  {
    id: "turn-1-user",
    role: "user",
    text: `The upload test fails about 1 run in ${failsOneIn} on CI. Can you find out why?`,
  },
  {
    id: "turn-1-assistant",
    role: "assistant",
    text: `I ran \`${check.command}\` and it failed ${failures} times, always at the Upload click.\n\nThe test clicks Upload before the file input is attached, so the click lands on nothing and the upload never starts.`,
  },
  {
    id: "turn-2-user",
    role: "user",
    text: "Why only on CI? It passes every time on my laptop.",
  },
  {
    id: "turn-2-assistant",
    role: "assistant",
    text: "Your laptop is usually fast enough to attach the input before the test reaches the click. CI’s runners are slower, so the click often comes first.\n\nSo the test isn’t flaky in the usual sense. It races the page, and CI loses the race more often.",
  },
  {
    id: "turn-3-user",
    role: "user",
    text: "Fix it so the test doesn’t depend on timing.",
  },
  {
    id: "turn-3-assistant",
    role: "assistant",
    text: `The test now waits for the file input before it clicks Upload, and ${check.runs} runs in a row pass.\n\nThe change touches ${changed} files, ready for review.`,
  },
  {
    id: "turn-4-user",
    role: "user",
    text: "Open a pull request and ask Leo to review it.",
  },
  {
    id: "turn-4-assistant",
    role: "assistant",
    text: `I opened #${pr.number}: Wait for the file input before upload, and asked Leo for a review.\n\nThe branch stays as it is until he replies.`,
  },
]

export function MessageScrollerDemo() {
  // Opens two turns in, so the scroller shows a conversation before anyone presses send.
  const chat = useScriptedChat(script, 4)
  // A reset starts the conversation over: the new transcript fades in where the old one was
  // (DESIGN.md §Motion), on the box that stays.
  const [resets, setResets] = React.useState(0)
  const contentRef = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(contentRef, resets)
  const busy = chat.status !== "ready"

  return (
    <MessageScrollerProvider>
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Fix the flaky upload test</CardTitle>
            <CardDescription>Running on this machine</CardDescription>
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
                        setResets((count) => count + 1)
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
          <CardContent ref={contentRef} className="min-h-0 flex-1 overflow-hidden p-0">
            {chat.messages.length === 0 ? (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MessageCircleIcon />
                  </EmptyMedia>
                  <EmptyTitle>Start a session</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <MessageScroller>
                <MessageScrollerViewport>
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
            )}
          </CardContent>
          <CardFooter className="flex-col gap-2 border-t-0 bg-transparent">
            <Composer
              next={chat.next}
              status={chat.status}
              onSend={chat.send}
              emptyText="No messages queued. Reset the session."
            >
            </Composer>
          </CardFooter>
        </Card>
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
            className="line-clamp-2 opacity-60 transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) data-[status=ready]:opacity-100"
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
                  className="rounded-full"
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
            className="ml-auto rounded-full"
            aria-label="Send"
          >
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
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
              <Markdown size="sm" streaming={message.streaming}>
                {message.text}
              </Markdown>
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}
