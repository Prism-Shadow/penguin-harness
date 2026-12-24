# Stat

One reading, such as a count, a spend or a duration, with its label and a line of detail.

Import from `@prismshadow/penguin-kit`: `Stat`, `StatGroup`, `StatLabel`, `StatValue`, `StatUnit`, `StatDescription`, `StatAction`, `StatChip`, `statVariants`.

## Props

- **Stat** `variant?: "default" | "outline"`
- **StatGroup** `columns?: 2 | 3 | 4 | 5 | 6`
- **StatChip** `label: string`

## Usage

```tsx
import {
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit"
```

```tsx
<Stat>
  <StatLabel>Spend</StatLabel>
  <StatValue>
    $30.62<StatUnit>of $50</StatUnit>
  </StatValue>
  <StatDescription>Last 7 days</StatDescription>
</Stat>
```

## Composition

```text
StatGroup
└── Stat
    ├── StatLabel
    ├── StatValue
    │   └── StatUnit
    ├── StatAction
    └── StatDescription
```

`StatGroup` fits as many columns as it can, each at least 12rem wide. Set `--stat-min` to change the width.

With `columns`, the stats share the row instead: at most that many equal columns, and fewer once a column would be narrower than `--stat-min`, which is 9rem here. Four tiles then become a 2 by 2 grid on a phone.

The gap is `--stat-gap`, 16px by default. Set the variable rather than a `gap-*` class, so the column widths follow it.
