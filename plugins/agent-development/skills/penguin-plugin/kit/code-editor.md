# Code Editor

A CodeMirror 6 field for editing code, loaded on first use.

Import from `@prismshadow/penguin-kit`: `CodeEditor`.

## Props

- **CodeEditor** `autoFocus?: boolean`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `onSave?: (value: string) => void`, `language?: string`, `lineNumbers?: boolean`, `wrap?: boolean`, `readOnly?: boolean`, `placeholder?: string`

## Usage

```tsx
import { CodeEditor } from "@prismshadow/penguin-kit"
```

```tsx fragment
const [value, setValue] = React.useState(source)

<CodeEditor value={value} onValueChange={setValue} language="ts" aria-label="penguin.config.ts" />
```

Give it a height, such as `h-72`. It scrolls inside.

When you replace `value` from outside, the cursor and scroll position stay where they were.

## A whole example

```tsx
import { CodeEditor } from "@prismshadow/penguin-kit"

export function CodeEditorWrap() {
  return (
    <CodeEditor
      defaultValue="pnpm install --frozen-lockfile && pnpm --filter @prismshadow/penguin-kit run build && pnpm test -- --reporter=dot"
      placeholder="Commands to run before each session"
      wrap
      lineNumbers={false}
      aria-label="Setup script"
      className="min-h-28 w-full max-w-md"
    />
  )
}
```
