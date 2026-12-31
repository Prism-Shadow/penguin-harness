# Icon Text

An icon with a few words or a figure beside it: a count, a link out, a reason.

Import from `@prismshadow/penguin-kit`: `IconText`.

## Props

- **IconText** `icon`, `size?: "default" | "sm"`, `label?: string`

## Usage

```tsx
import { IconText } from "@prismshadow/penguin-kit"
import { UsersIcon } from "lucide-react"
```

```tsx
<IconText icon={<UsersIcon />} label="Agents that use it">
  3
</IconText>
```

A figure alone does not say what it counts. Give it a `label`: it shows in a tooltip, and a screen reader reads it after the figure.

For several facts on one line, use [Meta Line](meta-line.md).

## A whole example

```tsx
import { ClockIcon, ShieldAlertIcon, UsersIcon } from "lucide-react"

import { IconText } from "@prismshadow/penguin-kit"

export function IconTextDemo() {
  return (
    <div className="text-muted-foreground flex w-full max-w-xs flex-col items-start gap-3 text-xs">
      <div className="flex gap-3">
        <IconText icon={<UsersIcon />} label="Agents that use it">
          3
        </IconText>
        <IconText icon={<ClockIcon />} label="Time taken">
          1m 12s
        </IconText>
      </div>
      <IconText icon={<ShieldAlertIcon />} size="default" className="text-sm">
        A command rule asks before this runs.
      </IconText>
    </div>
  )
}
```
