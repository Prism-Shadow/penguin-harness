# Kbd

A key or shortcut, drawn as a keycap.

Import from `@prismshadow/penguin-kit`: `Kbd`, `KbdGroup`.

## Usage

```tsx
import { Kbd, KbdGroup } from "@prismshadow/penguin-kit"
```

```tsx
<Kbd>Ctrl</Kbd>
```

## Composition

Use the following composition to build `Kbd` and `KbdGroup`:

```text
Kbd
KbdGroup
├── Kbd
└── Kbd
```

## A whole example

```tsx
import { Kbd, KbdGroup } from "@prismshadow/penguin-kit"

export default function KbdDemo() {
  return (
    <div className="flex flex-col items-center gap-4">
      <KbdGroup>
        <Kbd>⌃</Kbd>
        <Kbd>⌥</Kbd>
        <Kbd>⇧</Kbd>
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
      <KbdGroup>
        <Kbd>Ctrl</Kbd>
        <Kbd>Shift</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
    </div>
  )
}
```
