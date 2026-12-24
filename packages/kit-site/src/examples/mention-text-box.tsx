"use client"

import * as React from "react"
import { Mention, Textarea } from "@prismshadow/penguin-kit"

export default function MentionTextBox() {
  const [text, setText] = React.useState("@Ada can you look at the invoice?")
  return (
    <div className="relative w-full max-w-sm">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 border border-transparent px-2.5 py-2 text-base wrap-break-word whitespace-pre-wrap text-transparent md:text-sm"
      >
        {text.split(/(@\w+)/).map((part, i) =>
          part.startsWith("@") ? (
            <Mention key={i} variant="backdrop">
              {part}
            </Mention>
          ) : (
            part
          ),
        )}
      </div>
      <Textarea
        aria-label="Message"
        className="relative bg-transparent"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}
