"use client"

import { useHighlightedCode } from "@prismshadow/penguin-kit"
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const code = `  if (!session) {
    throw new Error("No session " + id)
  }

  const runs = await store.runs.list({
    sessionId: session.id,
    orderBy: { startedAt: "desc" },
  })

  return { session, runs }
}`

export function CodeBlockStartLine() {
  const lines = useHighlightedCode(code, "tsx")

  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>{sessions.fixFlaky.files![0].path}</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent lineNumbers startLine={995}>
          {lines.map((line, index) => (
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
