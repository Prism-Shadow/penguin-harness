"use client"

import * as React from "react"
import { ArrowDownIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Markdown,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

const reply = `The access token lives for ${tokenRefresh.ttlMinutes} minutes, and the refresh starts at the expiry time, so the first request after it fails with 401.

Start the refresh 30 seconds early:

\`\`\`ts
export function scheduleRefresh(token: Token) {
  const at = token.expiresAt - 30_000
  return setTimeout(refresh, at - Date.now())
}
\`\`\`

The retry then finds a fresh token and the person stays signed in. I also added a test that moves the clock past the expiry and checks that no request fails.`

// The reply arrives a few characters at a time. While the reader is at the end, the scroller
// follows it; once they scroll up, it stays put and the button takes them back.
export function PatternStreamingFollow() {
  const [shown, setShown] = React.useState(0)
  const streaming = shown > 0 && shown < reply.length

  React.useEffect(() => {
    if (!streaming) return
    const id = window.setTimeout(() => setShown((n) => Math.min(reply.length, n + 6)), 40)
    return () => window.clearTimeout(id)
  }, [shown, streaming])

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <MessageScrollerProvider>
        <MessageScroller className="h-72 rounded-xl border">
          <MessageScrollerViewport aria-label="Conversation">
            <MessageScrollerContent aria-busy={streaming} className="gap-4 p-4 text-sm">
              <MessageScrollerItem messageId="question" scrollAnchor>
                <Message align="end">
                  <MessageContent>
                    <Bubble variant="muted" align="end">
                      <BubbleContent>{`Why does the session drop after ${tokenRefresh.ttlMinutes} minutes?`}</BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
              {shown > 0 ? (
                <MessageScrollerItem messageId="reply">
                  <Message>
                    <MessageContent>
                      <Bubble variant="ghost">
                        <BubbleContent>
                          <Markdown streaming={streaming}>{reply.slice(0, shown)}</Markdown>
                        </BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              ) : null}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton size="sm" variant="outline" className="rounded-full px-3">
            <ArrowDownIcon data-icon="inline-start" />
            Jump to latest
          </MessageScrollerButton>
        </MessageScroller>
      </MessageScrollerProvider>
      <Button size="sm" variant="outline" className="self-start" disabled={streaming} onClick={() => setShown(1)}>
        {shown === 0 ? "Stream the reply" : "Stream it again"}
      </Button>
    </div>
  )
}
