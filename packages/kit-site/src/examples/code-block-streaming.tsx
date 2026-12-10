"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  useHighlightedCode,
} from "@prismshadow/penguin-kit"

const blocks: {
  title?: string
  language: string
  code: string
  lineNumbers?: boolean
  highlight?: number[]
  diff?: boolean
}[] = [
  {
    title: "packages/web/src/run-command.ts",
    language: "ts",
    lineNumbers: true,
    code: `export async function runCommand(session: Session, command: string) {
  const decision = await session.requestApproval({
    tool: "run_command",
    summary: command,
  })
  if (decision !== "allow") return { exitCode: null, output: "Denied" }

  return session.run(command)
}`,
  },
  {
    language: "bash",
    code: "pnpm add @prismshadow/penguin-kit",
  },
  {
    title: "packages/web/src/session.ts",
    language: "ts",
    lineNumbers: true,
    diff: true,
    code: ` export function startSession(task: string) {
   const machine = pickMachine()
-  return machine.run(task)
+  const session = machine.run(task, { approvals: "ask" })
+  session.on("approval", notify)
+  return session
 }`,
  },
  {
    title: "penguin.config.ts",
    language: "ts",
    lineNumbers: true,
    highlight: [2, 3, 4],
    code: `export default {
  machine: "build-box-02",
  approvals: {
    run_command: "ask",
    read_file: "allow",
  },
}`,
  },
  {
    title: ".env.local",
    language: "bash",
    code: "PENGUIN_MACHINE_TOKEN=your-machine-token",
  },
]

// Where each block starts in the stream.
const offsets = blocks.map((_, index) =>
  blocks.slice(0, index).reduce((total, block) => total + block.code.length, 0)
)
const total = blocks.reduce((sum, block) => sum + block.code.length, 0)

function StreamingBlock({
  block,
  code,
}: {
  block: (typeof blocks)[number]
  code: string
}) {
  const rows = code.split("\n")
  // A diff row starts with +, - or a space. The marker is not part of the code.
  const source = block.diff ? rows.map((row) => row.slice(1)).join("\n") : code
  const lines = useHighlightedCode(source, block.language)

  return (
    <CodeBlock>
      {block.title && (
        <CodeBlockHeader>
          <CodeBlockTitle>{block.title}</CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton
              value={source}
              disabled={code.length < block.code.length}
            />
          </CodeBlockActions>
        </CodeBlockHeader>
      )}
      <CodeBlockContent lineNumbers={block.lineNumbers}>
        {lines.map((line, index) => (
          <CodeBlockLine
            key={index}
            variant={
              block.diff
                ? rows[index]?.startsWith("+")
                  ? "added"
                  : rows[index]?.startsWith("-")
                    ? "removed"
                    : "default"
                : block.highlight?.includes(index)
                  ? "highlighted"
                  : "default"
            }
          >
            {line}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

export function CodeBlockStreaming() {
  const [length, setLength] = React.useState(total)

  React.useEffect(() => {
    if (length >= total) {
      return
    }

    const timeout = setTimeout(() => setLength(length + 3), 16)
    return () => clearTimeout(timeout)
  }, [length])

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      {blocks.map(
        (block, index) =>
          length > offsets[index] && (
            <StreamingBlock
              key={block.code}
              block={block}
              code={block.code.slice(0, length - offsets[index])}
            />
          )
      )}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={length < total}
        onClick={() => setLength(0)}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  )
}
