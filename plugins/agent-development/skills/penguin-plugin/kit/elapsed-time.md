# Elapsed Time

How long something has run, its final duration, or the time until it runs again.

Import from `@prismshadow/penguin-kit`: `ElapsedTime`, `Countdown`, `formatDuration`.

## Props

- **ElapsedTime** `startTime?: Date | number | string`, `endTime?: Date | number | string`, `running?: boolean`, `offset?: number`, `format?: "clock" | "short" | (milliseconds: number) => ReactNode`, `interval?: number`
- **Countdown** `to: Date | number | string`, `format?: "clock" | "short" | (milliseconds: number) => ReactNode`, `onComplete?: () => void`

## Usage

```tsx
import { ElapsedTime } from "@prismshadow/penguin-kit"
```

```tsx fragment
<ElapsedTime startTime={run.startedAt} endTime={run.endedAt} />
```

Pass the work’s own `startTime`, so the clock doesn’t restart when the component remounts.
