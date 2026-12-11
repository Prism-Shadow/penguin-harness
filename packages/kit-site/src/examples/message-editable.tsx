"use client"

import * as React from "react"
import { PencilIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Message,
  MessageContent,
  MessageFooter,
  Textarea,
} from "@prismshadow/penguin-kit"

export function MessageEditable() {
  const [text, setText] = React.useState("Rename the settings route to preferences.")
  const [draft, setDraft] = React.useState<string | null>(null)

  return (
    <div className="flex w-full max-w-sm flex-col gap-6 py-6">
      <Message align="end">
        <MessageContent>
          {draft === null ? (
            <>
              <Bubble>
                <BubbleContent>{text}</BubbleContent>
              </Bubble>
              <MessageFooter>
                <Button variant="ghost" size="xs" onClick={() => setDraft(text)}>
                  <PencilIcon />
                  Edit
                </Button>
              </MessageFooter>
            </>
          ) : (
            <form
              className="flex w-full flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (draft.trim()) setText(draft.trim())
                setDraft(null)
              }}
            >
              <Textarea
                aria-label="Edit message"
                value={draft}
                autoFocus
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setDraft(null)
                }}
              />
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save and resend
                </Button>
              </div>
            </form>
          )}
        </MessageContent>
      </Message>
    </div>
  )
}
