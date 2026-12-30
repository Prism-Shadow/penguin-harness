# Diff

Two versions of a file, or a patch, with changed lines and words marked.

Import from `@prismshadow/penguin-kit`: `Diff`, `DiffHeader`, `DiffTitle`, `DiffActions`, `DiffStat`, `DiffContent`, `DiffFooter`.

## Props

- **Diff** `before?: string`, `after?: string`, `patch?: string`, `language?: string`, `context?: number`, `exact?: boolean`
- **DiffStat** `added?: number`, `removed?: number`
- **DiffContent** `view?: "split" | "unified"`, `rows?: number`, `renderText?: DrawDiffText`, `wrap?: boolean`

## Usage

```tsx
import {
  Diff,
  DiffActions,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
} from "@prismshadow/penguin-kit"
```

```tsx fragment
<Diff before={oldText} after={newText} language="ts">
  <DiffHeader>
    <DiffTitle>packages/kit/src/components/sidebar.tsx</DiffTitle>
    <DiffStat />
  </DiffHeader>
  <DiffContent />
</Diff>
```

## Composition

```text
Diff
├── DiffHeader
│   ├── DiffTitle
│   ├── DiffStat
│   └── DiffActions
├── DiffContent
└── DiffFooter
```

## A whole example

```tsx
import { Diff, DiffContent } from "@prismshadow/penguin-kit"

const before = `The agent can run any command in the workspace without asking, as long as the command does not touch files outside the project directory.`
const after = `The agent asks before it runs a command in the workspace, unless the command is on the allow list in the project config and does not touch files outside the project directory.`

export function DiffWrap() {
  return (
    <Diff before={before} after={after} className="w-full max-w-md">
      <DiffContent wrap />
    </Diff>
  )
}
```
