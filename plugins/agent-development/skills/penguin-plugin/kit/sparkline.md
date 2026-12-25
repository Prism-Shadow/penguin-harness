# Sparkline

How one figure moved lately, as a line with no axis.

Import from `@prismshadow/penguin-kit`: `Sparkline`, `sparklinePoints`.

## Props

- **Sparkline** `values: readonly number[]`, `label: string`

## Usage

```tsx
import { Sparkline } from "@prismshadow/penguin-kit"
```

```tsx
<Sparkline values={[20, 24, 40, 38, 42]} label="Processor, the last 5 readings" />
```

## A whole example

```tsx
import { Sparkline, Stat, StatDescription, StatLabel, StatUnit, StatValue } from "@prismshadow/penguin-kit"

export function SparklineDemo() {
  return (
    <Stat className="w-48">
      <StatLabel>Processor</StatLabel>
      <StatValue>
        42<StatUnit>%</StatUnit>
      </StatValue>
      <Sparkline values={[20, 24, 40, 38, 31, 29, 35, 42]} label="Processor, the last 8 readings" />
      <StatDescription>12 cores</StatDescription>
    </Stat>
  )
}
```
