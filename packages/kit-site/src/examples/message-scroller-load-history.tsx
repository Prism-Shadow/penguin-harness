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
  CardFooter,
  CardHeader,
  CardTitle,
  Markdown,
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

import { baseUiBump, machines, minutesAgo, nightlyAudit, sessionClock, sessions } from "../blocks/demo-data"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

// The night on build-box-02, from demo-data: the audit, the failed Base UI bump and the two sessions running now.
const { dependencyAudit: audit, bumpBaseUi, migrate, bumpVite } = sessions

const history: ChatMessage[] = [
  { id: "hist-1-user", role: "user", text: "Summarize what happened on build-box-02 overnight." },
  {
    id: "hist-1-assistant",
    role: "assistant",
    text: `The nightly dependency audit finished at ${sessionClock(audit, "en")}. It found ${nightlyAudit.patchUpdates} packages with a newer patch release and no advisories.\n\nNo other session ran on \`build-box-02\` until Migrate settings forms to Field started at ${sessionClock(migrate, "en")}.`,
  },
  { id: "hist-2-user", role: "user", text: "Did the failed Base UI bump run again?" },
  {
    id: "hist-2-assistant",
    role: "assistant",
    text: `No. Bump Base UI to 1.6 failed yesterday at ${sessionClock(bumpBaseUi, "en")} and nobody restarted it.\n\nIts log ends in \`ERR_PNPM_FETCH_404\`: the registry has no \`@base-ui/react@${baseUiBump.missing}\`.`,
  },
  { id: "hist-3-user", role: "user", text: "What is running on it now?" },
  {
    id: "hist-3-assistant",
    role: "assistant",
    text: `${machines.buildBox.sessions} sessions: Migrate settings forms to Field, for ${minutesAgo(migrate)} minutes, and Bump Vite and fix the build, for ${minutesAgo(bumpVite)}.\n\nEach has its own checkout, so they don’t share a working tree.`,
  },
  { id: "hist-4-user", role: "user", text: "Will the Vite bump hit the same error?" },
  {
    id: "hist-4-assistant",
    role: "assistant",
    text: "Not likely. The Base UI bump asked for a version the registry doesn’t have, and the Vite bump doesn’t touch Base UI.\n\nIf the build breaks, its log stays on `build-box-02` next to the session.",
  },
  { id: "hist-5-user", role: "user", text: "Keep an eye on both and tell me if either fails." },
  {
    id: "hist-5-assistant",
    role: "assistant",
    text: "I will check both sessions every few minutes and post here if either stops with an error.\n\nIf both finish, I will list what each changed so you can review them together.",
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
          </CardFooter>
        </Card>
      </div>
    </MessageScrollerProvider>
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
