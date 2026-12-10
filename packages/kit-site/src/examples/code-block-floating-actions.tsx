import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@prismshadow/penguin-kit"

const output = `$ pnpm add @prismshadow/penguin-kit
Progress: resolved 412, reused 398, downloaded 14, added 14, done
dependencies:
+ @prismshadow/penguin-kit 0.3.0
Done in 2.8s using pnpm v10.18.0`

export function CodeBlockFloatingActions() {
  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockActions>
          <CodeBlockCopyButton value={output} />
        </CodeBlockActions>
        <CodeBlockContent>{output}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
