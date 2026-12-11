"use client"

import { FileCodeIcon } from "lucide-react"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  useHighlightedCode,
} from "@prismshadow/penguin-kit"

const code = `export default {
  approvals: {
    run_command: "ask",
    read_file: "allow",
  },
}`

export function CodeBlockTypeset() {
  const lines = useHighlightedCode(code, "ts")

  return (
    <div className="w-full max-w-md text-sm leading-relaxed [&>*+*]:mt-4 [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.9em] [&_h3]:text-base [&_h3]:font-semibold">
      <h3>Ask before running commands</h3>
      <p>
        Set <code>run_command</code> to <code>ask</code> in the project config.
        Reading files stays automatic.
      </p>
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>
            <FileCodeIcon />
            penguin.config.ts
          </CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={code} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent lineNumbers>
          {lines.map((line, index) => (
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
      <p>
        Every command the agent proposes now waits in the approvals list until
        you allow or deny it.
      </p>
    </div>
  )
}
