"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"

import { sessions, uploadStory } from "../blocks/demo-data"

// The upload story: the check's runs, on This Mac (sessions.uploadTest.machine), and the files it changed.
const { runs } = uploadStory.check
const changed = sessions.uploadTest.files!.length

const text = `The upload test fails because it clicks Upload before the file input is attached. On a slow machine the input mounts after the button.

I added a wait for the input and ran the test ${runs} times on This Mac. All ${runs} runs passed.

The change touches ${changed} files, all test code: the spec, its fixtures and the Playwright config. The app itself doesn’t change.`

// Short enough that the Chinese reply, about 120 characters, folds too.
const previewLength = 100

export function BubbleCollapsible() {
  const [open, setOpen] = React.useState(false)
  const isLong = text.length > previewLength
  const preview = `${text.slice(0, previewLength)}…`

  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble align="end">
        <BubbleContent>Why does the upload test fail?</BubbleContent>
      </Bubble>

      <Bubble variant="muted">
        <BubbleContent className="whitespace-pre-line">
          <Collapsible open={open} onOpenChange={setOpen}>
            <div>{open || !isLong ? text : preview}</div>
            {isLong ? (
              <CollapsibleTrigger
                render={
                  <Button
                    variant="link"
                    className="gap-1 p-0 text-muted-foreground"
                  />
                }
              >
                {open ? "Show less" : "Show more"}
                <ChevronDownIcon
                  data-icon="inline-end"
                  className="group-data-panel-open/button:rotate-180"
                />
              </CollapsibleTrigger>
            ) : null}
          </Collapsible>
        </BubbleContent>
      </Bubble>
    </div>
  )
}
