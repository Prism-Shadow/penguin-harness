"use client"

import * as React from "react"

import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"

const suggestions = [
  "Add a dark mode toggle",
  "Fix the failing build",
  "Write tests for the form",
  "Upgrade to Next.js 16",
  "Add a loading state",
  "Find unused dependencies",
]

export function SuggestionsDemo() {
  const [sent, setSent] = React.useState<string | null>(null)
  return (
    <div className="flex w-full max-w-lg flex-col gap-3">
      <Suggestions>
        {suggestions.map((suggestion) => (
          <Suggestion key={suggestion} suggestion={suggestion} onClick={setSent} />
        ))}
      </Suggestions>
      <p className="text-muted-foreground text-sm">{sent ? `Sent: ${sent}` : "Pick a suggestion to send it."}</p>
    </div>
  )
}
