"use client"

import { ChevronDownIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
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

const prompts = script.filter((message) => message.role === "user")

export function MessageScrollerCommands() {
  return (
    <MessageScrollerProvider defaultScrollPosition="end">
      <div className="relative flex w-full flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Commands</CardTitle>
            <CardDescription>Drive the transcript from outside.</CardDescription>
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
        <div className="mx-auto max-w-sm px-0.5 text-center text-xs text-balance text-muted-foreground">
          Use the menu to jump to any prompt in the session.
        </div>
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
