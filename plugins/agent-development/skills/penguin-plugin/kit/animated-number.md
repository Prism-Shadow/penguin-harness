# Animated Number

A number that counts to its new value when it changes.

Import from `@prismshadow/penguin-kit`: `AnimatedNumber`.

## Props

- **AnimatedNumber** `value: number`, `spring?: SpringPreset`, `format?: NumberFormatOptions`, `locales?: Locale | readonly (string | Locale)[] | string`, `formatter?: (value: number) => string`

## Usage

```tsx
import { AnimatedNumber } from "@prismshadow/penguin-kit"
```

```tsx
<AnimatedNumber value={48210} />
```

## A whole example

```tsx
import * as React from "react"

import { AnimatedNumber, Button } from "@prismshadow/penguin-kit"

export function AnimatedNumberDemo() {
  const [value, setValue] = React.useState(48210)
  return (
    <div className="flex flex-col items-center gap-4">
      <AnimatedNumber value={value} className="font-heading text-3xl font-semibold" />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setValue((v) => v + 1200)}>
          Add 1,200
        </Button>
        <Button variant="outline" size="sm" onClick={() => setValue(0)}>
          Reset
        </Button>
      </div>
    </div>
  )
}
```
