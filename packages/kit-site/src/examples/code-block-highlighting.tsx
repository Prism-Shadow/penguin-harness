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
  { "id": "s_412", "status": "running", "cost": 0.84 },
  { "id": "s_411", "status": "needs-approval", "cost": 0.12 },
  { "id": "s_409", "status": "done", "cost": 2.31 }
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
