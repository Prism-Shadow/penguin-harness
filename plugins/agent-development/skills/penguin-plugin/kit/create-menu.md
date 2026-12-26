# Create Menu

One button with a plus that makes a new thing, and a menu of the ways to make it.

Import from `@prismshadow/penguin-kit`: `CreateMenu`.

## Props

- **CreateMenu** `shape?: "cell" | "default" | "pill"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `label: string`, `ways: readonly CreateWay[]`, `variant?: "default" | "outline"`, `size?: "default" | "sm"`, `align?: "center" | "end" | "start"`

## Usage

```tsx
import { CreateMenu } from "@prismshadow/penguin-kit"
```

```tsx
<CreateMenu
  label="New agent"
  ways={[
    { key: "form", title: "Fill in a form", hint: "Name, description and plugins", onSelect: () => {} },
    { key: "import", title: "Import a file", hint: "An agent exported elsewhere", onSelect: () => {} },
  ]}
/>
```

## A whole example

```tsx
import { CreateMenu } from "@prismshadow/penguin-kit"

export default function CreateMenuDemo() {
  return (
    <CreateMenu
      label="New agent"
      align="center"
      ways={[
        {
          key: "ai",
          title: "Have AI write it",
          hint: "Say what it is for",
          hotkey: "a",
          onSelect: () => {},
        },
        {
          key: "form",
          title: "Fill in a form",
          hint: "Name, description and plugins",
          hotkey: "n",
          onSelect: () => {},
        },
        {
          key: "import",
          title: "Import a file",
          hint: "An agent exported elsewhere",
          hotkey: "u",
          onSelect: () => {},
        },
      ]}
    />
  )
}
```
