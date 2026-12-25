# Message Scroller

A chat scroll container that keeps the reader’s place while replies stream.

Import from `@prismshadow/penguin-kit`: `MessageScrollerProvider`, `MessageScroller`, `MessageScrollerViewport`, `MessageScrollerContent`, `MessageScrollerItem`, `MessageScrollerButton`, `MessageScrollerFloatingButton`, `MessageScrollerNotice`, `useMessageScroller`, `useMessageScrollerScrollable`, `useMessageScrollerVisibility`, `MessageScrollerFrame`.

## Props

- **MessageScrollerItem** `enter?: boolean`
- **MessageScrollerButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`
- **MessageScrollerFloatingButton** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **MessageScrollerFrame** `contentClassName?: string`, `overlay?`

## Usage

```tsx
import {
  Message,
  Marker,
  MarkerContent,
  MessageContent,
} from "@prismshadow/penguin-kit"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@prismshadow/penguin-kit"
```

```tsx
type ChatMessage = { id: string; role: "user" | "assistant"; text: string }

export function Transcript({ messages }: { messages: ChatMessage[] }) {
  return (
    <MessageScrollerProvider>
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent>
            {messages.map((message) => (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={message.role === "user"}
              >
                <Message>
                  <MessageContent>{message.text}</MessageContent>
                </Message>
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
```

`MessageScroller` fills its parent, so give the parent a height.

```tsx
<div className="flex h-screen flex-col">
  <MessageScrollerProvider>
    <MessageScroller className="flex-1">{/* transcript */}</MessageScroller>
  </MessageScrollerProvider>
</div>
```

## Composition

```tsx
<MessageScrollerProvider>
  <MessageScroller>
    <MessageScrollerViewport>
      <MessageScrollerContent>
        <MessageScrollerItem>
          {/* a message, marker, or row */}
        </MessageScrollerItem>
        <MessageScrollerItem />
        <MessageScrollerItem />
      </MessageScrollerContent>
    </MessageScrollerViewport>
    <MessageScrollerButton />
  </MessageScroller>
</MessageScrollerProvider>
```

| Part | Role |
| --- | --- |
| `MessageScrollerProvider` | Holds the scroll state and the behavior props. |
| `MessageScroller` | The styled frame. |
| `MessageScrollerViewport` | The scrolling element. |
| `MessageScrollerContent` | Holds the rows. |
| `MessageScrollerItem` | One row: a message, a marker, a typing indicator or a “load earlier” row. Wrap every child of the content in one. |
| `MessageScrollerButton` | Scrolls to the start or end. Inactive when there is nothing to scroll to. It floats centred just above the scroller’s foot, small and opaque, over the text. The text runs on beside it at full ink down to the foot: don’t fade, mask or pad the transcript for it. |
