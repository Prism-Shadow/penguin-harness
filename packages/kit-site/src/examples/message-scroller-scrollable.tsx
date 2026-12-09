"use client"

import {
  Bubble,
  BubbleContent,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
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

type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
}

const tables = [
  { name: "sessions", rows: "18,204" },
  { name: "machines", rows: "42" },
  { name: "approvals", rows: "3,911" },
  { name: "tool_calls", rows: "96,550" },
  { name: "transcripts", rows: "18,204" },
  { name: "budgets", rows: "311" },
]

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
    <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
      <Card className="h-140 w-full gap-0 overflow-hidden rounded-3xl shadow-sm ring-foreground/5 [--card-spacing:--spacing(5)]">
        <CardHeader className="gap-1 border-b">
          <CardTitle>Scroll status</CardTitle>
          <CardDescription>
            Where the reader can scroll from the current position.
          </CardDescription>
        </CardHeader>
        <MessageScrollerProvider defaultScrollPosition="start">
          <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
            <MessageScroller>
              <MessageScrollerViewport aria-label="Messages, scrollable example">
                <MessageScrollerContent className="gap-4 p-(--card-spacing)">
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
          </CardContent>
          <ScrollStateFooter />
        </MessageScrollerProvider>
      </Card>
      <div className="px-0.5 text-center text-xs text-muted-foreground">
        Scroll the transcript to see the footer update.
      </div>
    </div>
  )
}

function ScrollStateFooter() {
  const { start, end } = useMessageScrollerScrollable()

  return (
    <CardFooter className="justify-center border-t text-center text-sm text-muted-foreground">
      {getScrollStatus({ start, end })}
    </CardFooter>
  )
}

// `start` and `end` say whether there is more to scroll toward each edge.
function getScrollStatus({ start, end }: { start: boolean; end: boolean }) {
  if (start && end) return "You can scroll both ways."
  if (end) return "You are at the top. You can only scroll down."
  if (start) return "You are at the bottom. You can only scroll up."
  return "All messages fit in the viewport."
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
