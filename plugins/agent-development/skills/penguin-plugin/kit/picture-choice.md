# Picture Choice

A choice made by its picture, such as a theme, a typeface or a background.

Import from `@prismshadow/penguin-kit`: `PictureChoices`, `PictureChoice`, `PictureChoiceMedia`, `PictureChoiceLabel`, `PictureChoiceNote`, `PictureChoiceAdd`.

## Props

- **PictureChoices** `form?: string`, `disabled?: boolean`, `name?: string`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `value?: Value`, `defaultValue?: Value`, `onValueChange?: (value: Value) => void`
- **PictureChoice** `disabled?: boolean`, `value: any`
- **PictureChoiceAdd** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `busy?: boolean`

## Usage

```tsx
import {
  PictureChoice,
  PictureChoiceAdd,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
} from "@prismshadow/penguin-kit"
```

```tsx
<PictureChoices aria-label="Typeface" defaultValue="sans" className="grid-cols-3">
  <PictureChoice value="sans">
    <PictureChoiceMedia className="h-14">Aa</PictureChoiceMedia>
    <PictureChoiceLabel>Sans</PictureChoiceLabel>
  </PictureChoice>
</PictureChoices>
```

Set the columns on `PictureChoices` and the picture’s height on `PictureChoiceMedia`. To put a `PictureChoiceAdd` into the same grid, give `PictureChoices` the class `contents`.

## Composition

```text
PictureChoices
└── PictureChoice
    ├── PictureChoiceMedia
    └── PictureChoiceLabel
        └── PictureChoiceNote

PictureChoiceAdd
└── PictureChoiceMedia
```

## A whole example

```tsx
import { useState } from "react"
import {
  PictureChoice,
  PictureChoiceAdd,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
} from "@prismshadow/penguin-kit"

const faces = [
  { value: "sans", name: "Sans", note: "Geist", className: "font-sans" },
  { value: "mono", name: "Mono", note: "Geist Mono", className: "font-mono" },
  { value: "serif", name: "Serif", note: "Georgia", className: "font-serif" },
]

export default function PictureChoiceDemo() {
  const [face, setFace] = useState("sans")
  return (
    <div className="grid w-full max-w-md grid-cols-4 gap-3">
      <PictureChoices
        aria-label="Typeface"
        value={face}
        onValueChange={setFace}
        className="contents"
      >
        {faces.map((option) => (
          <PictureChoice key={option.value} value={option.value}>
            <PictureChoiceMedia className="flex h-14 items-center justify-center text-xl">
              <span className={option.className}>Aa</span>
            </PictureChoiceMedia>
            <PictureChoiceLabel>
              {option.name}
              <PictureChoiceNote>{option.note}</PictureChoiceNote>
            </PictureChoiceLabel>
          </PictureChoice>
        ))}
      </PictureChoices>
      <PictureChoiceAdd>
        <PictureChoiceMedia className="h-14" />
        Add a font
      </PictureChoiceAdd>
    </div>
  )
}
```
