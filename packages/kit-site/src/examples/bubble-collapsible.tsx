"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"

const text = `The upload test fails because it clicks Upload before the file input is attached. On a slow machine the input mounts about 200 ms after the button.

I checked the three other tests that upload files. They wait for the input already.

I added the same wait to the upload test and ran it 20 times on build-box-02. All 20 runs passed.

The change is one line in the test. The app itself doesn’t change.`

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
