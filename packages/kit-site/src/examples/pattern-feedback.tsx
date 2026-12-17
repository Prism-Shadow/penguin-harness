"use client"

import * as React from "react"
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, RefreshCcwIcon, ThumbsDownIcon, ThumbsUpIcon } from "lucide-react"

import { Button, Message, MessageContent, MessageFooter, Suggestion, Suggestions, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

// The first answer is right; the retry blames a middleware, the wrong answer a person rates down.
const answers = [
  "The refresh starts only when the token expires. Start it 30 seconds early.",
  "The middleware rejects an expired token before it tries to refresh it. Move the refresh above the expiry check.",
]

function Action({ label, onClick, pressed, children }: { label: string; onClick?: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={pressed} onClick={onClick} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

// Retry adds a version instead of replacing the answer; the arrows move between versions. A
// thumbs down offers reasons to tap, none required.
export function PatternFeedback() {
  const [versions, setVersions] = React.useState(1)
  const [current, setCurrent] = React.useState(0)
  const [rating, setRating] = React.useState<"up" | "down" | null>(null)
  const [reason, setReason] = React.useState<string | null>(null)

  return (
    <Message className="w-full max-w-md">
      <MessageContent>
        <p className="text-sm">{answers[current % answers.length]}</p>
        <MessageFooter className="-ml-2 flex-wrap">
          <Action label="Copy">
            <CopyIcon />
          </Action>
          <Action label="Good response" pressed={rating === "up"} onClick={() => setRating(rating === "up" ? null : "up")}>
            <ThumbsUpIcon />
          </Action>
          <Action label="Bad response" pressed={rating === "down"}
            onClick={() => {
              setRating(rating === "down" ? null : "down")
              setReason(null)
            }}>
            <ThumbsDownIcon />
          </Action>
          <Action
            label="Retry"
            onClick={() => {
              setVersions((v) => v + 1)
              setCurrent(versions)
              setRating(null)
              setReason(null)
            }}
          >
            <RefreshCcwIcon />
          </Action>
          {versions > 1 ? (
            <span className="text-muted-foreground flex items-center text-xs tabular-nums">
              <Action label="Previous version" onClick={() => setCurrent((c) => Math.max(0, c - 1))}>
                <ChevronLeftIcon />
              </Action>
              {current + 1} / {versions}
              <Action label="Next version" onClick={() => setCurrent((c) => Math.min(versions - 1, c + 1))}>
                <ChevronRightIcon />
              </Action>
            </span>
          ) : null}
        </MessageFooter>
        {rating === "down" && !reason ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-muted-foreground text-xs">What was wrong?</span>
            <Suggestions className="flex-wrap">
              {["Not correct", "Didn’t follow the request", "Too long"].map((reason) => (
                <Suggestion key={reason} suggestion={reason} onClick={setReason} />
              ))}
            </Suggestions>
          </div>
        ) : null}
      </MessageContent>
    </Message>
  )
}
