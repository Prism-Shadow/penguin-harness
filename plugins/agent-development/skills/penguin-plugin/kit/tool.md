# Tool

One tool call the agent makes, with its input, output, errors and approval.

Import from `@prismshadow/penguin-kit`: `Tool`, `ToolHeader`, `ToolAction`, `ToolStatusIcon`, `ToolTitle`, `ToolTarget`, `ToolMeta`, `ToolDescription`, `ToolContent`, `ToolInput`, `ToolParameter`, `ToolOutput`, `useToolState`.

## Props

- **Tool** `disabled?: boolean`, `onOpenChange?: (open: boolean) => void`, `defaultOpen?: boolean`, `variant?: "default" | "group"`, `sticky?: boolean`, `open?: `, `state?`
- **ToolHeader** `matched?: boolean`, `type?: "dynamic-tool" | `tool-${string}``, `toolName?: string`, `title?`, `input?: unknown`, `state?`
- **ToolTarget** `code?: boolean`, `position?: "end" | "middle"`
- **ToolContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`
- **ToolInput** `input?: unknown`
- **ToolParameter** `label`, `code?: boolean`
- **ToolOutput** `output?: unknown`, `errorText?: string`, `display?`

## Usage

```tsx
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Tool state="output-available">
  <ToolHeader>
    <ToolTitle>Ran</ToolTitle>
    <ToolTarget code>git status --short</ToolTarget>
    <ToolMeta>0.4s</ToolMeta>
  </ToolHeader>
  <ToolContent>
    <ToolInput input={{ command: "git status --short" }} />
    <ToolOutput output=" M packages/web/src/settings/page.tsx" />
  </ToolContent>
</Tool>
```

The header reads name, target, figures: `ToolTitle` is the tool’s name in a word or two. `ToolTarget` is what the call acts on, such as a path, a command or a query; it takes the free space and is the part that truncates. `ToolMeta` holds the duration or a count at the row’s end.

A path target is cut in the middle so its file name shows; a command is cut at the end so it reads in order. A row with nothing to open keeps the chevron’s column only when a sibling row opens; otherwise its figures end at the list’s edge.

`ToolInput` shows an object of plain values as one row per key, and anything deeper as JSON in a code block labelled “Parameters” with a copy button. `ToolOutput` shows text or JSON in the same kind of block, labelled “Result”, or “Failed” for an error. A long block is capped at twelve lines and scrolls.

## Composition

```text
Tool
├── ToolHeader
│   ├── ToolStatusIcon (rendered for you)
│   ├── ToolTitle
│   ├── ToolTarget
│   ├── ToolMeta
│   └── ToolAction
└── ToolContent
    ├── ToolInput
    │   └── ToolParameter
    └── ToolOutput
```

## A whole example

```tsx
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@prismshadow/penguin-kit"

const part = {
  type: "tool-web_search",
  toolCallId: "call_1",
  state: "output-available",
  input: { query: "PenguinHarness connect a remote machine over SSH" },
} as const

export function ToolAiSdk() {
  return (
    <Tool defaultOpen className="max-w-md">
      <ToolHeader type={part.type} state={part.state} input={part.input} />
      <ToolContent>
        <ToolInput input={part.input} />
        <ToolOutput
          output={
            <ul className="list-disc ps-5 text-sm">
              <li>Add the machine’s address under Settings › Machines.</li>
              <li>A session can’t start on a machine that is offline.</li>
            </ul>
          }
        />
      </ToolContent>
    </Tool>
  )
}
```
