"use client"

import * as React from "react"

import {
  Bubble,
  BubbleContent,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderTitle,
  cn,
  Markdown,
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
  Truncate,
  useMessageScroller,
  useMessageScrollerVisibility,
} from "@prismshadow/penguin-kit"

import { sessionChanges, sessions, uploadStory } from "../blocks/demo-data"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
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
    text: `The test now waits for the file input before it clicks Upload, and ${check.runs} runs in a row pass.\n\nThe change touches ${changed} files, ready for review.\n\nBefore you merge, note what the wait hides: if the input ever gets slow to attach, this test still passes.\n\nIf that matters, I can add a separate check that fails when the input is slow to appear. It keeps the two concerns apart.`,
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

const prompts = script.filter((message) => message.role === "user")

export function MessageScrollerVisibility() {
  return (
    <MessageScrollerProvider scrollMargin={12}>
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>Transcript outline</ChatHeaderTitle>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <TranscriptOutline />
        </ChatHeaderActions>
      </ChatHeader>
      <div className="min-h-0 flex-1">
        <MessageScroller>
          <MessageScrollerViewport aria-label="Messages, visibility example">
            <MessageScrollerContent className="gap-4 p-4">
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
        render={<Button variant="ghost" size="icon-sm" className="flex-col gap-1" />}
        aria-label="Open transcript outline"
      >
        {prompts.map((message) => (
          // ui-allow hand-box: a mark for each question, lit where the reader is
          <span
            key={message.id}
            data-current={message.id === currentAnchorId}
            className={cn(
              "h-0.5 w-4 bg-muted-foreground/40 data-[current=true]:bg-foreground",
              interacted && "transition-colors"
            )}
          />
        ))}
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-0.5 p-1">
        {prompts.map((message) => (
          <Button
            key={message.id}
            variant={message.id === currentAnchorId ? "secondary" : "ghost"}
            size="sm"
            aria-current={message.id === currentAnchorId ? "location" : undefined}
            className="justify-start"
            onClick={() =>
              scrollToMessage(message.id, { align: "start", behavior: "smooth" })
            }
          >
            <Truncate>{message.text}</Truncate>
          </Button>
        ))}
      </PopoverContent>
    </Popover>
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
