"use client"

import * as React from "react"

import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"
import { Message, MessageContent } from "@prismshadow/penguin-kit"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@prismshadow/penguin-kit"
import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

import { backupStory } from "../blocks/demo-data"

// The backup story from demo-data: build-box-02's backup volume filled up and the nightly backup failed.
const b = backupStory

const messages = [
  {
    id: "open-0",
    role: "user",
    text: "Check build-box-02 before tonight’s release.",
  },
  {
    id: "open-0-reply",
    role: "assistant",
    text: `CPU and RAM are normal, but the disk is at 100% and last night’s backup did not run. The release build needs about ${b.releaseBuildGB} GB of free space, so it would fail too.`,
  },
  {
    id: "open-1",
    role: "user",
    text: "Why did the nightly backup on build-box-02 skip?",
  },
  {
    id: "open-2",
    role: "assistant",
    text: `The volume hit 100% at ${b.failedAt}, so the job exited with \`${b.error}\`.`,
  },
  {
    id: "open-3",
    role: "user",
    text: "Which snapshots can I delete?",
  },
  {
    id: "open-4",
    role: "assistant",
    text: `The ${b.oldSnapshots} snapshots older than ${b.retentionDays} days are outside the retention policy, ${b.oldGB} GB in all.\n\n1. Delete them.\n2. Rerun tonight’s backup.\n3. Alert at ${b.alertPercent}% disk use.\n\nDeleting them brings the volume down to ${b.percentAfterCleanup}%. Tonight’s backup needs about ${b.backupGB} GB, so it fits with room to spare.\n\nI can delete them now and start the backup by hand, or leave both for the ${b.failedAt} run. Deleting needs your approval either way, because the snapshots can’t be restored afterwards.`,
  },
] satisfies Array<{
  id: string
  role: "user" | "assistant"
  text: string
}>

const positions = [
  { value: "start", label: "Top" },
  { value: "end", label: "Bottom" },
  { value: "last-anchor", label: "Last turn" },
] satisfies Array<{
  value: "start" | "end" | "last-anchor"
  label: string
}>

export function MessageScrollerOpeningPosition() {
  const [positionKey, setPositionKey] = React.useState(0)
  const [position, setPosition] = React.useState<
    "start" | "end" | "last-anchor"
  >("last-anchor")

  return (
    <div className="relative flex flex-col gap-4">
      <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="gap-1 border-b">
          <CardTitle>Opening position</CardTitle>
        </CardHeader>
        <CardContent className="flex-1 overflow-hidden p-0">
          <MessageScrollerProvider>
            <OpeningPositionScroller
              position={position}
              positionKey={positionKey}
            />
          </MessageScrollerProvider>
        </CardContent>
        <CardFooter className="flex items-center justify-center border-t">
          <Tabs
            value={position}
            onValueChange={(value) => {
              if (
                value === "start" ||
                value === "end" ||
                value === "last-anchor"
              ) {
                setPosition(value)
                setPositionKey((key) => key + 1)
              }
            }}
            className="w-full"
          >
            <TabsList className="w-full">
              {positions.map((option) => (
                <TabsTrigger key={option.value} value={option.value}>
                  {option.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardFooter>
      </Card>
    </div>
  )
}

function OpeningPositionScroller({
  position,
  positionKey,
}: {
  position: "start" | "end" | "last-anchor"
  positionKey: number
}) {
  const { scrollToEnd, scrollToMessage, scrollToStart } = useMessageScroller()

  React.useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (position === "start") {
        scrollToStart({ behavior: "auto" })
        return
      }

      if (position === "end") {
        scrollToEnd({ behavior: "auto" })
        return
      }

      scrollToMessage("open-3", {
        align: "start",
        behavior: "auto",
        scrollMargin: 64,
      })
    })

    return () => {
      cancelAnimationFrame(frame)
    }
  }, [position, positionKey, scrollToEnd, scrollToMessage, scrollToStart])

  return (
    <MessageScroller>
      <MessageScrollerViewport aria-label="Messages, opening position example">
        <MessageScrollerContent className="p-(--card-spacing)">
          {messages.map((message) => {
            const isUserMessage = message.role === "user"

            return (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={isUserMessage}
              >
                <Message align={isUserMessage ? "end" : "start"}>
                  <MessageContent>
                    <Bubble variant={isUserMessage ? "muted" : "ghost"}>
                      <BubbleContent className="space-y-2">
                        {message.text
                          .split(/\n\s*\n/)
                          .map((paragraph) => paragraph.trim())
                          .filter(Boolean)
                          .map((paragraph, index) => (
                            <p key={index} className="whitespace-pre-wrap">
                              {paragraph}
                            </p>
                          ))}
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            )
          })}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </MessageScroller>
  )
}
