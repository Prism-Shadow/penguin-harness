"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"
import {
  Button,
  HtmlPreview,
  HtmlPreviewActions,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
} from "@prismshadow/penguin-kit"

const html = `<!doctype html>
<html>
  <body style="font: 15px system-ui; margin: 24px">
    <button id="b">Clicked 0 times</button>
    <script>
      let n = 0
      b.onclick = () => (b.textContent = "Clicked " + ++n + " times")
    </script>
  </body>
</html>`

export function HtmlPreviewStreaming() {
  const [length, setLength] = React.useState(0)
  React.useEffect(() => {
    if (length >= html.length) return
    const timer = setTimeout(() => setLength((l) => l + 6), 30)
    return () => clearTimeout(timer)
  }, [length])
  const streaming = length < html.length

  return (
    <HtmlPreview className="w-full max-w-md">
      <HtmlPreviewHeader>
        <HtmlPreviewTitle>counter.html</HtmlPreviewTitle>
        <HtmlPreviewActions>
          <Button variant="ghost" size="icon-xs" aria-label="Replay" onClick={() => setLength(0)}>
            <RotateCcwIcon />
          </Button>
        </HtmlPreviewActions>
      </HtmlPreviewHeader>
      <HtmlPreviewContent streaming={streaming}>{html.slice(0, length)}</HtmlPreviewContent>
    </HtmlPreview>
  )
}
