import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton } from "@prismshadow/penguin-kit"

const prompt = `Create an agent that sorts my notes.

- Keep one Markdown file for each topic, and an index of all files.
- Merge what is said twice.
- After each note, say which file it went to.`

export function CodeBlockProse() {
  return (
    <CodeBlock size="sm" className="max-w-md">
      <CodeBlockActions className="top-1.5 right-1.5">
        <CodeBlockCopyButton value={prompt} />
      </CodeBlockActions>
      <CodeBlockContent prose className="max-h-48 pe-9">
        {prompt}
      </CodeBlockContent>
    </CodeBlock>
  )
}
