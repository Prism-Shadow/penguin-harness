"use client"

import * as React from "react"
import { ArrowUpIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@prismshadow/penguin-kit"

type Turn = { id: number; role: "user" | "assistant"; text: string }

const reply =
  "CI loads .env.ci, which sets UPLOAD_BACKOFF_MS to the production value, 1.5 seconds. Your laptop loads .env.local, which sets it to 100. The test drops the connection after 200 ms and expects the retry within a second, so on CI it times out before the retry begins. Passing backoffMs: 50 to the uploader in the test removes the dependency on the environment."

// "build‑box‑02" is written with a non-breaking hyphen (U+2011): a machine name never splits.
const asks = ["Why does the upload test fail only on CI?", "And on my laptop?", "Fix it."]

export function MotionStreaming() {
  const [turns, setTurns] = React.useState<Turn[]>([
    { id: 0, role: "user", text: "The upload test fails about one run in five on CI." },
    { id: 1, role: "assistant", text: "I ran it 40 times on build‑box‑02: it failed 7 times, always in the test that drops the connection after 200 ms and expects the retry within a second." },
    { id: 2, role: "user", text: "Is it the network on build‑box‑02?" },
    { id: 3, role: "assistant", text: "No. The retry waits for the full backoff, which starts at 1.5 seconds on CI, so the test gives up before the retry begins. The network is fine: the same run passes when the backoff is short." },
  ])
  const [streaming, setStreaming] = React.useState(false)
  const id = React.useRef(4)

  const send = () => {
    if (streaming) return
    const ask = asks[Math.floor(id.current / 2 - 2) % asks.length]
    const userId = id.current++
    const replyId = id.current++
    setTurns((t) => [...t, { id: userId, role: "user", text: ask }])
    setStreaming(true)
    let shown = 0
    window.setTimeout(() => {
      setTurns((t) => [...t, { id: replyId, role: "assistant", text: "" }])
      const timer = window.setInterval(() => {
        shown += 5
        setTurns((t) => t.map((x) => (x.id === replyId ? { ...x, text: reply.slice(0, shown) } : x)))
        if (shown >= reply.length) {
          window.clearInterval(timer)
          setStreaming(false)
        }
      }, 30)
    }, 400)
  }

  return (
    <div className="flex h-[22rem] w-full max-w-xl flex-col gap-3 rounded-xl border p-3">
      <MessageScrollerProvider>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport data-motion-target>
            <MessageScrollerContent className="gap-4 p-2">
              {turns.map((turn) => (
                <MessageScrollerItem
                  key={turn.id}
                  scrollAnchor={turn.role === "user"}
                  // Four short turns: render them all, so the exchange is on screen before the first send.
                  className="[content-visibility:visible]"
                >
                  {turn.role === "user" ? (
                    <Message align="end">
                      <MessageContent>
                        <Bubble align="end" variant="muted">
                          <BubbleContent>{turn.text}</BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  ) : (
                    <Message>
                      <MessageContent className="text-sm">{turn.text}</MessageContent>
                    </Message>
                  )}
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <Button className="self-end" size="sm" onClick={send} disabled={streaming} data-motion-action="send">
        <ArrowUpIcon />
        Send the next question
      </Button>
    </div>
  )
}
