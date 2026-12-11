"use client"

import {
  Bubble,
  BubbleContent,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  Message,
  MessageContent,
  useHighlightedCode,
} from "@prismshadow/penguin-kit"

const code = `export default {
  approvals: {
    run_command: "ask",
    write_file: "ask",
    read_file: "allow",
  },
}`

export function CodeBlockChat() {
  const lines = useHighlightedCode(code, "ts")

  return (
    <div className="flex w-full max-w-md flex-col gap-4 text-sm">
      <Message align="end">
        <MessageContent>
          <Bubble variant="muted" align="end">
            <BubbleContent>
              How do I make the agent ask before it runs a command?
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent className="gap-3">
          <p>Set the tool to ask in the project config:</p>
          <CodeBlock>
            <CodeBlockHeader>
              <CodeBlockTitle>penguin.config.ts</CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton value={code} />
              </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent>
              {lines.map((line, index) => (
                <CodeBlockLine key={index}>{line}</CodeBlockLine>
              ))}
            </CodeBlockContent>
          </CodeBlock>
          <p>
            New sessions pick it up. Each command then waits in the approvals
            list until you allow it.
          </p>
        </MessageContent>
      </Message>
    </div>
  )
}
