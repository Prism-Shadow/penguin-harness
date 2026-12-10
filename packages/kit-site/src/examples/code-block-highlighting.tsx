"use client"

import { useHighlightedCode } from "@prismshadow/penguin-kit"
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@prismshadow/penguin-kit"

const code = `[
  { "id": "ses_7q4n2", "status": "running", "cost": 3.71 },
  { "id": "ses_3m9x7", "status": "waiting", "cost": 0.71 },
  { "id": "ses_4b8w6", "status": "done", "cost": 2.75 }
]`

export function CodeBlockHighlighting() {
  const lines = useHighlightedCode(code, "json")

  return (
    <div className="w-full max-w-xl">
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>
            <code>list_sessions</code> output
          </CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent>
          {lines.map((line, index) => (
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
