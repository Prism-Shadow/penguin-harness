"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"
import { Button, Markdown } from "@prismshadow/penguin-kit"

const response = `Set the \`deploy\` tool to **ask** in the project config. Sessions that are already running keep their old policy until you restart them.

\`\`\`ts
export default {
  approvals: {
    deploy: "ask",
    run_command: "ask",
  },
}
\`\`\`

Each deploy then waits in the approvals list. See [the approvals guide](https://example.com/approvals) for the rest.`

/** Replays `text` a few characters at a time, the way a model streams tokens. */
function useSimulatedStream(text: string) {
  const [length, setLength] = React.useState(0)

  React.useEffect(() => {
    if (length >= text.length) return
    const timeout = setTimeout(() => setLength((value) => value + 3), 20)
    return () => clearTimeout(timeout)
  }, [length, text.length])

  return { text: text.slice(0, length), streaming: length < text.length, replay: () => setLength(0) }
}

export function MarkdownStreaming() {
  const stream = useSimulatedStream(response)

  return (
    <div className="flex min-h-96 w-full max-w-md flex-col items-start gap-3">
      <Markdown size="sm" streaming={stream.streaming} className="w-full">
        {stream.text}
      </Markdown>
      <Button variant="outline" size="sm" onClick={stream.replay} disabled={stream.streaming}>
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  )
}
