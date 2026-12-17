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
  cn,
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useSwapAnimation,
} from "@prismshadow/penguin-kit"

import { minutesAgo, sessions } from "../blocks/demo-data"

// Entrances animate transform and opacity only, so the row's measured height never changes and
// anchoring and auto-scroll have nothing to fight. Reduced motion turns them off. Each preset
// times itself with the kit's motion-overlay pair (--duration-enter, --ease-out) rather than
// duration-* / ease-*, which would also set transition-duration and so transition every property.
const animations = {
  fade: { name: "Fade", className: "animate-in fade-in motion-overlay" },
  pop: {
    name: "Pop",
    className:
      "animate-in fade-in zoom-in-95 slide-in-from-bottom-2 origin-bottom-right motion-overlay",
  },
  rise: {
    name: "Rise",
    className: "animate-in fade-in slide-in-from-bottom-4 motion-overlay",
  },
  none: { name: "None", className: "" },
} as const

type AnimationId = keyof typeof animations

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
    reset() {
      setCount(initialCount)
      setStatus("ready")
    },
  }
}

// The session waiting for approval in demo-data, and the push it asks to run.
const push = sessions.fixFlaky.waitingFor!.command

const script: ChatMessage[] = [
  {
    id: "anim-1-user",
    role: "user",
    text: "List the chats that are still waiting for approval.",
  },
  {
    id: "anim-1-assistant",
    role: "assistant",
    text: `One chat is waiting. Fix flaky e2e in session list wants to run \`${push}\`.\n\nIt has been waiting for ${minutesAgo(sessions.fixFlaky)} minutes.`,
  },
  {
    id: "anim-2-user",
    role: "user",
    text: "Allow it, then open a pull request for Leo to review.",
  },
  {
    id: "anim-2-assistant",
    role: "assistant",
    text: `Allowed \`${push}\` once. The fix is on origin, and the pull request is open with Leo as the reviewer.\n\nNothing is merged until he approves.`,
  },
  {
    id: "anim-3-user",
    role: "user",
    text: "Tell me when Leo approves.",
  },
  {
    id: "anim-3-assistant",
    role: "assistant",
    text: "I will watch the pull request and post here when the review lands. If Leo asks for changes, I will summarize them before touching the branch.",
  },
]

export function MessageScrollerAnimation() {
  const chat = useScriptedChat(script, 2)
  // A reset starts the conversation over: the new transcript fades in where the old one was
  // (DESIGN.md §Motion), on the box that stays.
  const [resets, setResets] = React.useState(0)
  const contentRef = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(contentRef, resets)
  const [animationId, setAnimationId] = React.useState<AnimationId>("pop")
  // Remember the preset each message was sent with, so changing it never replays old rows.
  const [sentWith, setSentWith] = React.useState<Record<string, AnimationId>>({})
  const busy = chat.status !== "ready"

  return (
    <div className="relative flex w-full flex-col gap-4">
      <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="border-b">
          <CardTitle>Animation</CardTitle>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Reset animated messages"
              disabled={chat.messages.length === 0 || busy}
              onClick={() => {
                chat.reset()
                setResets((count) => count + 1)
                setSentWith({})
              }}
            >
              <RotateCwIcon />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent ref={contentRef} className="min-h-0 flex-1 overflow-hidden p-0">
          {chat.messages.length === 0 ? (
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
                <MessageScrollerViewport aria-label="Messages, animation example">
                  <MessageScrollerContent
                    aria-busy={busy}
                    className="gap-4 p-(--card-spacing)"
                  >
                    {chat.messages.map((message) => (
                      <ChatRow
                        key={message.id}
                        message={message}
                        scrollAnchor={message.role === "user"}
                        className={cn(
                          message.role === "user" &&
                            animations[sentWith[message.id] ?? "none"].className,
                          "motion-reduce:animate-none"
                        )}
                      />
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          )}
        </CardContent>
        <CardFooter className="border-t">
          <Select
            value={animationId}
            onValueChange={(value) => setAnimationId(value as AnimationId)}
          >
            <SelectTrigger aria-label="Animation preset">
              <SelectValue>{animations[animationId].name}</SelectValue>
            </SelectTrigger>
            <SelectContent align="start" side="top">
              <SelectGroup>
                {(Object.keys(animations) as AnimationId[]).map((id) => (
                  <SelectItem key={id} value={id}>
                    {animations[id].name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="icon"
            className="ml-auto"
            aria-label="Send message"
            disabled={!chat.next || busy}
            onClick={() => {
              if (!chat.next) return
              setSentWith((value) => ({ ...value, [chat.next!.id]: animationId }))
              chat.send()
            }}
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
      enter={false}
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
