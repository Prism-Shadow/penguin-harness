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
  Marker,
  MarkerContent,
  Message,
  MessageContent,
  MessageHeader,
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

import { person } from "../blocks/demo-data"

const currentUser = person.name

const initialItems = [
  {
    id: "group-1",
    type: "message",
    sender: person.name,
    role: "participant",
    text: "Agent, can you find out why the upload test is flaky?",
  },
  {
    id: "group-2",
    type: "message",
    sender: "Agent",
    role: "assistant",
    text: "The test clicks Upload before the file input is attached. If @leo agrees, I’ll make it wait for the input.",
  },
  {
    id: "group-3",
    type: "message",
    sender: person.name,
    role: "participant",
    text: "Can you take a look, @leo?",
    scrollAnchor: true,
  },
] satisfies GroupChatItem[]

const leoMarker = {
  id: "group-4",
  type: "event",
  text: "Leo Park joined the chat",
  scrollAnchor: true,
} satisfies GroupChatItem

const leoMessage = {
  id: "group-5",
  type: "message",
  sender: "Leo Park",
  role: "participant",
  text: "Agreed. The test shouldn’t race the page. Go ahead.",
} satisfies GroupChatItem

type GroupChatItem =
  | {
      id: string
      type: "event"
      text: string
      scrollAnchor?: boolean
    }
  | {
      id: string
      type: "message"
      sender: string
      role: "assistant" | "participant"
      text: string
      scrollAnchor?: boolean
    }

export function MessageScrollerGroupChat() {
  const [demoKey, setDemoKey] = React.useState(0)
  // A reset starts the conversation over in a new scroller: it fades in where the old one was
  // (DESIGN.md §Motion), on the box that stays.
  const contentRef = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(contentRef, demoKey)
  const [leoTurn, setLeoTurn] = React.useState<
    "idle" | "marker" | "message"
  >("idle")
  const items =
    leoTurn === "message"
      ? [...initialItems, leoMarker, leoMessage]
      : leoTurn === "marker"
        ? [...initialItems, leoMarker]
        : initialItems
  const buttonLabel =
    leoTurn === "idle" ? "Add Leo Park" : "Send as Leo Park"
  const isComplete = leoTurn === "message"

  return (
    <MessageScrollerProvider>
      <div className="relative flex flex-col gap-4">
        <Card className="mx-auto h-140 w-full max-w-sm gap-0 rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
          <CardHeader className="gap-1 border-b">
            <CardTitle>Group chat</CardTitle>
            <CardAction>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Reset conversation"
                      disabled={leoTurn === "idle"}
                      onClick={() => {
                        setLeoTurn("idle")
                        setDemoKey((key) => key + 1)
                      }}
                    />
                  }
                >
                  <RotateCwIcon />
                </TooltipTrigger>
                <TooltipContent>
                  <p>Reset</p>
                </TooltipContent>
              </Tooltip>
            </CardAction>
          </CardHeader>
          <CardContent ref={contentRef} className="min-h-0 flex-1 p-0">
            <MessageScrollerProvider>
              <MessageScroller key={demoKey}>
                <MessageScrollerViewport aria-label="Group chat messages">
                  <MessageScrollerContent className="p-(--card-spacing)">
                    {items.map((item) =>
                      item.type === "message" ? (
                        <GroupChatMessage key={item.id} item={item} />
                      ) : (
                        <GroupChatMarker
                          key={item.id}
                          item={item}
                          scrollAnchor={item.scrollAnchor}
                        />
                      )
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </CardContent>
          <CardFooter className="flex flex-col items-center gap-2 border-t">
            <Button
              type="button"
              disabled={isComplete}
              onClick={() =>
                setLeoTurn((turn) => (turn === "idle" ? "marker" : "message"))
              }
              className="w-full"
              variant="secondary"
            >
              {buttonLabel}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </MessageScrollerProvider>
  )
}

function GroupChatMessage({
  item,
}: {
  item: Extract<GroupChatItem, { type: "message" }>
}) {
  const isCurrentUser = item.sender === currentUser
  const variant = isCurrentUser
    ? "muted"
    : item.role === "assistant"
      ? "ghost"
      : "tinted"

  return (
    <MessageScrollerItem messageId={item.id} scrollAnchor={item.scrollAnchor}>
      <Message align={isCurrentUser ? "end" : "start"}>
        <MessageContent>
          {!isCurrentUser && <MessageHeader>{item.sender}</MessageHeader>}
          <Bubble variant={variant}>
            <BubbleContent>{item.text}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}

function GroupChatMarker({
  item,
  scrollAnchor = false,
}: {
  item: Extract<GroupChatItem, { type: "event" }>
  scrollAnchor?: boolean
}) {
  return (
    <MessageScrollerItem scrollAnchor={scrollAnchor}>
      <Marker variant="separator">
        <MarkerContent>{item.text}</MarkerContent>
      </Marker>
    </MessageScrollerItem>
  )
}
