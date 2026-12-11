import { CodeBlock, CodeBlockContent } from "@prismshadow/penguin-kit"

const code = `{
  "name": "penguin-harness",
  "private": true,
  "scripts": {
    "dev": "pnpm --filter @prismshadow/penguin-web dev",
    "build": "pnpm -r build"
  }
}`

export function CodeBlockLineNumbers() {
  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockContent lineNumbers>{code}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
