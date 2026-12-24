# Status

A state as an icon and a word, a dot, or an icon alone.

Import from `@prismshadow/penguin-kit`: `Status`, `StatusIcon`, `StatusDot`, `StatusLabel`, `statusVariants`, `useStatusLabel`.

## Props

- **Status** `status?: "error" | "idle" | "pending" | "running" | "stopped" | "success" | "warning"`, `variant?: "dot" | "icon"`
- **StatusIcon** `status?: "error" | "idle" | "pending" | "running" | "stopped" | "success" | "warning"`, `glyph?: ComponentClass<SVGProps<SVGSVGElement>, any> | FunctionComponent<SVGProps<SVGSVGElement>>`
- **StatusDot** `status?: "error" | "idle" | "pending" | "running" | "stopped" | "success" | "warning"`

## Usage

```tsx
import { Status } from "@prismshadow/penguin-kit"
```

```tsx
<Status status="error">Failed to start</Status>
```

Without children, it shows a default word for the state, such as “Failed”, in the app’s language. See i18n to change the words.

## Composition

```text
Status
├── StatusIcon | StatusDot
└── StatusLabel
```

To arrange the mark and the word yourself, pass the parts. They take the status from the `Status` around them.

## A whole example

```tsx
import { Status } from "@prismshadow/penguin-kit"

export function StatusDemo() {
  return (
    <div className="flex flex-col gap-2">
      <Status status="running" />
      <Status status="pending">Waiting for approval</Status>
      <Status status="success">Installed</Status>
      <Status status="warning">Update available</Status>
      <Status status="error">Failed to start</Status>
      <Status status="stopped" />
      <Status status="idle" />
    </div>
  )
}
```
