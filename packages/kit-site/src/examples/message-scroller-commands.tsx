"use client"

import { ChevronDownIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Markdown,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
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

const prompts = script.filter((message) => message.role === "user")

export function MessageScrollerCommands() {
  return (
    <MessageScrollerProvider defaultScrollPosition="end">
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Commands</CardTitle>
            <CardAction>
              <JumpMenu />
            </CardAction>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
            <MessageScroller>
              <MessageScrollerViewport aria-label="Messages, commands example">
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
      </div>
    </MessageScrollerProvider>
  )
}

function JumpMenu() {
  const { scrollToMessage } = useMessageScroller()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="secondary" />}>
        Jump to <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Prompts</DropdownMenuLabel>
          {prompts.map((message) => (
            <DropdownMenuItem
              key={message.id}
              onClick={() =>
                scrollToMessage(message.id, { align: "start", behavior: "smooth" })
              }
            >
              <span className="line-clamp-1 min-w-0" title={message.text}>
                {message.text}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
