"use client"

import {
  Bubble,
  BubbleContent,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderTitle,
  Markdown,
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

import { serverTables } from "../blocks/demo-data"

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

// The server database's tables, with their row counts from demo-data.
const tables = Object.entries(serverTables).map(([name, rows]) => ({ name, rows: rows.toLocaleString("en-US") }))

function remaining(count: number) {
  if (count === 0) return "That was the last table."
  return count === 1 ? "1 table left." : `${count} tables left.`
}

const messages: ChatMessage[] = tables.flatMap((table, index) => [
  {
    id: `migrate-${table.name}-user`,
    role: "user" as const,
    text: `Migrate the \`${table.name}\` table.`,
  },
  {
    id: `migrate-${table.name}-assistant`,
    role: "assistant" as const,
    text: `Copied ${table.rows} rows from \`${table.name}\` into the new schema and rebuilt its indexes. Row counts and checksums match on both sides.\n\nThe old table is renamed to \`${table.name}_legacy\` and stays read only until the cleanup step. ${remaining(tables.length - index - 1)}`,
  },
])

export function MessageScrollerScrollable() {
  return (
    <>
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>Position</ChatHeaderTitle>
        </ChatHeaderContent>
      </ChatHeader>
      <MessageScrollerProvider defaultScrollPosition="start">
        <div className="min-h-0 flex-1">
          <MessageScroller>
            <MessageScrollerViewport aria-label="Messages, scrollable example">
              <MessageScrollerContent className="gap-4 p-4">
                {messages.map((message) => (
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
        <ScrollStateFooter />
      </MessageScrollerProvider>
    </>
  )
}

function ScrollStateFooter() {
  const { start, end } = useMessageScrollerScrollable()

  return (
    <p className="p-4 text-center text-sm text-muted-foreground">
      {getScrollStatus({ start, end })}
    </p>
  )
}

// `start` and `end` say whether there is more to scroll toward each edge.
function getScrollStatus({ start, end }: { start: boolean; end: boolean }) {
  if (start && end) return "More above and below"
  if (end) return "At top"
  if (start) return "At bottom"
  return "All messages fit"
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
