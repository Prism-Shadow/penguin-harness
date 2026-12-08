"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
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

const question = "How do I stop the agent from running deploys without asking?"

const response = `Set the \`deploy\` tool to \`ask\` in the project config. Sessions that are already running keep their old policy until you restart them.

\`\`\`ts
export default {
  approvals: {
    deploy: "ask",
    run_command: "ask",
    read_file: "allow",
  },
}
\`\`\`

Each deploy then waits in the approvals list. Use \`Allow once\` to let a single run through.`

type Block =
  | { type: "text"; text: string }
  | { type: "code"; language: string; code: string; complete: boolean }

/**
 * Splits streamed Markdown into paragraphs and fenced code. A fence without its closing line is
 * still arriving, so it is marked incomplete. A real renderer (Streamdown, react-markdown) does
 * the same and lets you route fenced code to a CodeBlock.
 */
function parse(markdown: string): Block[] {
  const blocks: Block[] = []
  const parts = markdown.split(/^```/m)

  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      const newline = part.indexOf("\n")
      const language = newline === -1 ? part : part.slice(0, newline)
      const code = newline === -1 ? "" : part.slice(newline + 1).replace(/\n$/, "")
      blocks.push({
        type: "code",
        language: language.trim(),
        code,
        complete: index < parts.length - 1,
      })
      return
    }
    for (const paragraph of part.split(/\n\s*\n/)) {
      const text = paragraph.trim()
      if (text) blocks.push({ type: "text", text })
    }
  })

  return blocks
}

function InlineMarkdown({ text }: { text: string }) {
  return text.split(/(`[^`]+`)/).map((piece, index) =>
    piece.startsWith("`") && piece.endsWith("`") && piece.length > 1 ? (
      <code
        key={index}
        className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]"
      >
        {piece.slice(1, -1)}
      </code>
    ) : (
      piece
    )
  )
}

function MarkdownCodeBlock({
  code,
  language,
  complete,
}: {
  code: string
  language: string
  complete: boolean
}) {
  const lines = useHighlightedCode(code, language)

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>{language || "text"}</CodeBlockTitle>
        <CodeBlockActions>
          {/* Copying half a block is never what the reader wants. */}
          <CodeBlockCopyButton value={code} disabled={!complete} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

/** Replays `text` a few characters at a time, the way a model streams tokens. */
function useSimulatedStream(text: string) {
  const [length, setLength] = React.useState(text.length)

  React.useEffect(() => {
    if (length >= text.length) return
    const timeout = setTimeout(() => setLength((value) => value + 4), 24)
    return () => clearTimeout(timeout)
  }, [length, text.length])

  return {
    text: text.slice(0, length),
    streaming: length < text.length,
    replay: () => setLength(0),
  }
}

export function CodeBlockMarkdown() {
  const stream = useSimulatedStream(response)

  return (
    <div className="flex min-h-112 w-full max-w-md flex-col gap-4 py-6 text-sm">
      <Message align="end">
        <MessageContent>
          <Bubble align="end" variant="muted">
            <BubbleContent>{question}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent className="gap-3" aria-busy={stream.streaming}>
          {parse(stream.text).map((block, index) =>
            block.type === "code" ? (
              <MarkdownCodeBlock
                key={index}
                code={block.code}
                language={block.language}
                complete={block.complete}
              />
            ) : (
              <p key={index}>
                <InlineMarkdown text={block.text} />
              </p>
            )
          )}
        </MessageContent>
      </Message>
      <Button
        variant="outline"
        size="sm"
        className="mt-auto self-start"
        disabled={stream.streaming}
        onClick={stream.replay}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  )
}
