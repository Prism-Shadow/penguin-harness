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
  cn,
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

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
    id: "anim-1-user",
    role: "user",
    text: "List the sessions that are still waiting for approval.",
  },
  {
    id: "anim-1-assistant",
    role: "assistant",
    text: "Two sessions are waiting. `Fix the flaky upload test` wants to run `gh pr create` on build-01, and `Migrate the docs site` wants to write 14 files under `packages/docs`.\n\nBoth have been waiting for less than ten minutes.",
  },
  {
    id: "anim-2-user",
    role: "user",
    text: "Allow the pull request, hold the docs migration.",
  },
  {
    id: "anim-2-assistant",
    role: "assistant",
    text: "Allowed `gh pr create` once. The pull request is open and Mia has been asked to review it.\n\nThe docs migration stays paused. It will keep its place in the approvals list until you allow or deny it.",
  },
  {
    id: "anim-3-user",
    role: "user",
    text: "Tell me when Mia approves.",
  },
  {
    id: "anim-3-assistant",
    role: "assistant",
    text: "I will watch the pull request and post here when the review lands. If Mia asks for changes, I will summarize them before touching the branch.",
  },
]

export function MessageScrollerAnimation() {
  const chat = useScriptedChat(script)
  const [animationId, setAnimationId] = React.useState<AnimationId>("pop")
  // Remember the preset each message was sent with, so changing it never replays old rows.
  const [sentWith, setSentWith] = React.useState<Record<string, AnimationId>>({})
  const busy = chat.status !== "ready"

  return (
    <div className="relative flex w-full flex-col gap-4">
      <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="border-b">
          <CardTitle>Animation</CardTitle>
          <CardDescription>
            Choose how a sent message enters the session.
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Reset animated messages"
              disabled={chat.messages.length === 0 || busy}
              onClick={() => {
                chat.reset()
                setSentWith({})
              }}
            >
              <RotateCwIcon />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
          {chat.messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleDashedIcon />
                </EmptyMedia>
                <EmptyTitle>No messages yet</EmptyTitle>
                <EmptyDescription>
                  Press send to add the first message.
                </EmptyDescription>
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
      <div className="mx-auto max-w-sm px-0.5 text-center text-xs text-balance text-muted-foreground">
        Pick an animation, then press send to see it.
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
      enter={false}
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
