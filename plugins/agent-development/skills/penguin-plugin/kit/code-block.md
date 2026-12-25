# Code Block

Code, terminal output or a diff, with an optional header, line numbers and copy button.

Import from `@prismshadow/penguin-kit`: `CodeBlock`, `CodeBlockHeader`, `CodeBlockTitle`, `CodeBlockActions`, `CodeBlockCopyButton`, `CodeBlockContent`, `CodeBlockLine`, `CodeBlockLines`, `CodeBlockFooter`, `CodeBlockMark`, `codeBlockVariants`, `codeBlockLineVariants`.

## Props

- **CodeBlock** `variant?: "default" | "destructive"`, `size?: "default" | "sm"`
- **CodeBlockCopyButton** `focusableWhenDisabled?: boolean`, `value: readonly string[] & string | string`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **CodeBlockContent** `prose?: boolean`, `wrap?: boolean`, `lineNumbers?: boolean`, `startLine?: number`
- **CodeBlockLine** `variant?: "added" | "default" | "highlighted" | "removed"`
- **CodeBlockLines** `lines: readonly ReactNode[]`

## Usage

```tsx
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockMark,
  CodeBlockTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
export function TerminalOutput({ output }: { output: string }) {
  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>Terminal</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={output} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>{output}</CodeBlockContent>
    </CodeBlock>
  )
}
```

## Composition

```text
CodeBlock
├── CodeBlockHeader
│   ├── CodeBlockTitle
│   └── CodeBlockActions
│       └── CodeBlockCopyButton
├── CodeBlockActions (floating, when there is no header)
├── CodeBlockContent
│   └── CodeBlockLine
│       └── CodeBlockMark
└── CodeBlockFooter
```

`CodeBlockContent` takes a string or a list of `CodeBlockLine`. Use lines when you need line variants or highlighted tokens.

## A whole example

```tsx
import { CodeBlock, CodeBlockContent } from "@prismshadow/penguin-kit"

const output = `Error: The model "anthropic/claude-sonnet-5.5" returned an error: Request too large. The prompt is 212,431 tokens and the context window is 200,000 tokens. Remove some messages or summarize the conversation and try again.`

export function CodeBlockWrap() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <CodeBlock>
        <CodeBlockContent>{output}</CodeBlockContent>
      </CodeBlock>
      <CodeBlock>
        <CodeBlockContent wrap>{output}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}
```
