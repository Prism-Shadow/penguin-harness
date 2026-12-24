# Message

Lays out one turn of a chat: the avatar, the side and the sender’s name around a Bubble.

Import from `@prismshadow/penguin-kit`: `MessageGroup`, `Message`, `MessageAvatar`, `MessageContent`, `MessageFooter`, `MessageHeader`.

## Props

- **Message** `align?: "end" | "start"`

## Usage

```tsx
import {
  AgentAvatar,
  Bubble,
  BubbleContent,
  Button,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  Spinner,
} from "@prismshadow/penguin-kit"
```

```tsx
<Message>
  <MessageAvatar>
    <AgentAvatar id="agent_coder" />
  </MessageAvatar>
  <MessageContent>
    <Bubble>
      <BubbleContent>Tests pass. The deploy is waiting for your approval.</BubbleContent>
    </Bubble>
  </MessageContent>
</Message>
```

## Composition

Use the following composition to build a message:

```text
Message
├── MessageAvatar
└── MessageContent
    ├── MessageHeader
    ├── Bubble
    └── MessageFooter
```

Use `MessageGroup` to stack consecutive messages from the same sender:

```text
MessageGroup
├── Message
└── Message
```

## A whole example

```tsx
import {
  Bubble,
  BubbleContent,
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@prismshadow/penguin-kit"

export function MessageHeaderFooterDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Message>
        <MessageContent>
          <MessageHeader>Leo Park</MessageHeader>
          <Bubble variant="muted">
            <BubbleContent>I already checked the logs.</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message align="end">
        <MessageContent>
          <Bubble>
            <BubbleContent>
              Report’s in #releases. Ping @mira if anything’s off.
            </BubbleContent>
          </Bubble>
          <MessageFooter>
            <div>Read yesterday</div>
          </MessageFooter>
        </MessageContent>
      </Message>
    </div>
  )
}
```
