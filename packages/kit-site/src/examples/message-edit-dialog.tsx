"use client"

import * as React from "react"
import { PencilIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Message,
  MessageContent,
  MessageFooter,
  Textarea,
} from "@prismshadow/penguin-kit"

export function MessageEditDialog() {
  const [text, setText] = React.useState(
    "Summarize the failing tests and propose a fix for each, starting with the flakiest."
  )
  const [draft, setDraft] = React.useState(text)
  const [open, setOpen] = React.useState(false)

  return (
    <div className="flex w-full max-w-sm flex-col py-6">
      <Message align="end">
        <MessageContent>
          <Bubble>
            <BubbleContent>{text}</BubbleContent>
          </Bubble>
          <MessageFooter>
            <Dialog
              open={open}
              onOpenChange={(next) => {
                setOpen(next)
                if (next) setDraft(text)
              }}
            >
              <DialogTrigger render={<Button variant="ghost" size="xs" />}>
                <PencilIcon />
                Edit
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Edit message</DialogTitle>
                  <DialogDescription>The agent answers again from this message.</DialogDescription>
                </DialogHeader>
                <Textarea
                  aria-label="Message"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  className="min-h-32"
                />
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                  <Button
                    disabled={!draft.trim()}
                    onClick={() => {
                      setText(draft.trim())
                      setOpen(false)
                    }}
                  >
                    Save and resend
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </MessageFooter>
        </MessageContent>
      </Message>
    </div>
  )
}
