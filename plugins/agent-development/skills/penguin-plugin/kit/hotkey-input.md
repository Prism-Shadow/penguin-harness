# Hotkey Input

Records a keyboard shortcut and shows it as keycaps.

Import from `@prismshadow/penguin-kit`: `HotkeyInput`, `formatHotkey`.

## Props

- **HotkeyInput** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `placeholder?: string`, `disabled?: boolean`

## Usage

```tsx
import { HotkeyInput } from "@prismshadow/penguin-kit"
```

```tsx
<HotkeyInput defaultValue="mod+k" onValueChange={(hotkey) => console.log(hotkey)} />
```

Focus the box and press the keys; `Backspace` or `Delete` clears it, `Escape` stops recording, and `Tab` moves on. The value is a string such as `"mod+shift+k"`, where `mod` is ⌘ on a Mac and Ctrl elsewhere. A shortcut needs a modifier unless it is a function key.

To show a saved shortcut in a menu or tooltip, use `formatHotkey(value)`.

## A whole example

```tsx
import * as React from "react"

import { Field, FieldDescription, FieldLabel, HotkeyInput } from "@prismshadow/penguin-kit"

export default function HotkeyInputDemo() {
  const [hotkey, setHotkey] = React.useState("mod+k")
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="palette-hotkey">Open command palette</FieldLabel>
      <HotkeyInput id="palette-hotkey" value={hotkey} onValueChange={setHotkey} />
      <FieldDescription>Needs ⌘, Ctrl or Alt, unless it’s a function key.</FieldDescription>
    </Field>
  )
}
```
