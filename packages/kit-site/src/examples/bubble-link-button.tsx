"use client"

import { toast } from "@prismshadow/penguin-kit"

import {
  Bubble,
  BubbleContent,
  BubbleGroup,
} from "@prismshadow/penguin-kit"

export function BubbleLinkButtonDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble variant="muted">
        <BubbleContent>The fix is in. What next?</BubbleContent>
      </Bubble>
      <BubbleGroup>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Running the tests")} />}
          >
            Run the tests
          </BubbleContent>
        </Bubble>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Showing the diff")} />}
          >
            Show the diff
          </BubbleContent>
        </Bubble>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Opening a PR")} />}
          >
            Open a PR
          </BubbleContent>
        </Bubble>
      </BubbleGroup>
    </div>
  )
}
