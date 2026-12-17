import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "@prismshadow/penguin-kit"

const code = `export default {
  model: "claude-opus-5.5",
  machine: "build-box-02",
  approvals: {
    run_command: "ask",
    deploy: "ask",
  },
  budget: { weekly: 50 },
}`

const highlighted = [4, 5]

export function CodeBlockHighlightedLines() {
  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockContent lineNumbers>
          {code.split("\n").map((line, index) => (
            <CodeBlockLine
              key={index}
              variant={highlighted.includes(index) ? "highlighted" : "default"}
            >
              {line}
            </CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
