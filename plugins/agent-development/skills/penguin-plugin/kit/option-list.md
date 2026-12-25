# Option List

Answers to pick from, one to a full-width row, in a card that asks something.

Import from `@prismshadow/penguin-kit`: `OptionList`, `OptionListItem`, `OptionListTitle`, `OptionListDescription`.

## Props

- **OptionList** `value?: readonly string[]`, `defaultValue?: readonly string[]`, `onValueChange?`, `disabled?: boolean`, `orientation?: "horizontal" | "vertical"`, `loopFocus?: boolean`, `multiple?: boolean`
- **OptionListItem** `pressed?: boolean`, `defaultPressed?: boolean`, `disabled?: boolean`, `onPressedChange?`, `value?: string`, `icon?`

## Usage

```tsx
import {
  OptionList,
  OptionListDescription,
  OptionListItem,
  OptionListTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<OptionList aria-label="Store" onValueChange={(value) => console.log(value)}>
  <OptionListItem value="file">
    <OptionListTitle>One file</OptionListTitle>
    <OptionListDescription>No server to run.</OptionListDescription>
  </OptionListItem>
</OptionList>
```

## Composition

```text
OptionList
└── OptionListItem
    ├── OptionListTitle
    └── OptionListDescription
```

Put it straight into a [Card](card.md) after the header, without `CardContent`: the rows reach the card’s edges. It also closes the space under itself, at the end of a card as before a `CardFooter`.

## A whole example

```tsx
import * as React from "react"
import {
  Card,
  CardHeader,
  CardTitle,
  OptionList,
  OptionListDescription,
  OptionListItem,
  OptionListTitle,
} from "@prismshadow/penguin-kit"
import { PencilLineIcon } from "lucide-react"

const answers = [
  { value: "file", title: "One file", description: "No server to run, fine for one machine." },
  { value: "server", title: "A database server", description: "Several machines can write at once." },
]

export function OptionListDemo() {
  const [picked, setPicked] = React.useState<readonly string[]>(["file"])
  return (
    <Card size="sm" className="w-full max-w-md">
      <CardHeader>
        <CardTitle id="store-question">Where should sessions be kept?</CardTitle>
      </CardHeader>
      <OptionList
        aria-labelledby="store-question"
        value={picked}
        onValueChange={(value) => value.length > 0 && setPicked(value)}
      >
        {answers.map((answer) => (
          <OptionListItem key={answer.value} value={answer.value}>
            <OptionListTitle>{answer.title}</OptionListTitle>
            <OptionListDescription>{answer.description}</OptionListDescription>
          </OptionListItem>
        ))}
        <OptionListItem value="other" icon={<PencilLineIcon />}>
          <OptionListTitle>Other…</OptionListTitle>
        </OptionListItem>
      </OptionList>
    </Card>
  )
}
```
