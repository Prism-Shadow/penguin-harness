"use client"

import {
  Badge,
  Bubble,
  BubbleContent,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderTitle,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScrollerScrollable,
} from "@prismshadow/penguin-kit"

const messages = Array.from({ length: 12 }, (_, index) => ({
  id: `state-${index + 1}`,
  role: index % 2 === 0 ? "user" : "assistant",
  text:
    index % 2 === 0
      ? `Check section ${index / 2 + 1} of the transcript.`
      : `Section ${(index + 1) / 2} has no issues.`,
})) satisfies Array<{
  id: string
  role: "user" | "assistant"
  text: string
}>

export function MessageScrollerState() {
  return (
    <MessageScrollerProvider defaultScrollPosition="start">
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>Scroll state</ChatHeaderTitle>
        </ChatHeaderContent>
      </ChatHeader>
      <StatusBar />
      <div className="min-h-0 flex-1">
        <MessageScroller>
          <MessageScrollerViewport aria-label="Messages, state example">
            <MessageScrollerContent className="gap-4 p-4">
              {messages.map((message) => (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.role === "user"}
                >
                  <Message align={message.role === "user" ? "end" : "start"}>
                    <MessageContent>
                      <Bubble
                        variant={
                          message.role === "user" ? "default" : "muted"
                        }
                      >
                        <BubbleContent>{message.text}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </div>
    </MessageScrollerProvider>
  )
}

function StatusBar() {
  const { start, end } = useMessageScrollerScrollable()
  const states = [
    { label: "At top", on: !start },
    { label: "At bottom", on: !end },
    { label: "Older above", on: start },
    { label: "Newer below", on: end },
  ]

  return (
    <div className="flex flex-wrap gap-1.5 px-4 pt-3">
      {states.map((state) => (
        <Badge key={state.label} variant={state.on ? "default" : "outline"}>
          {state.label}
        </Badge>
      ))}
    </div>
  )
}
