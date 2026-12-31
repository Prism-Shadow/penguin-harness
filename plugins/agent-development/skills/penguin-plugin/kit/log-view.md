# Log View

Shows command output or a long log as it arrives, with ANSI colors.

Import from `@prismshadow/penguin-kit`: `LogView`, `LogViewHeader`, `LogViewTitle`, `LogViewActions`, `LogViewContent`, `LogFold`.

## Props

- **LogViewContent** `lines: readonly string[]`, `wrap?: boolean`, `lineNumbers?: boolean`, `startLine?: number`, `highlightLast?: boolean`
- **LogFold** `lines: readonly string[]`, `running?: boolean`, `copyLabel?: string`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `disabled?: boolean`

## Usage

```tsx
import {
  LogView,
  LogViewActions,
  LogViewContent,
  LogViewHeader,
  LogViewTitle,
} from "@prismshadow/penguin-kit"
```

```tsx fragment
<LogView>
  <LogViewHeader>
    <LogViewTitle>Terminal</LogViewTitle>
  </LogViewHeader>
  <LogViewContent lines={output} aria-label="Terminal output" />
</LogView>
```

## Composition

```text
LogView
├── LogViewHeader
│   ├── LogViewTitle
│   └── LogViewActions
└── LogViewContent
```
