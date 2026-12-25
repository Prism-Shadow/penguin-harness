# Staged Progress

One progress bar for a job that runs in a few stages.

Import from `@prismshadow/penguin-kit`: `StagedProgress`, `StagedProgressStage`.

## Props

- **StagedProgress** `value: number`, `stageValue?: number`, `status?: "failed" | "running" | "stopped" | "waiting"`
- **StagedProgressStage** `weight?: number`

## Usage

```tsx
import { StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit"
```

```tsx
<StagedProgress value={1} stageValue={0.64} aria-label="Install" aria-valuetext="Downloading">
  <StagedProgressStage />
  <StagedProgressStage weight={3} />
  <StagedProgressStage />
</StagedProgress>
```

`weight` sets a stage’s share of the bar, so a long download can take most of it.
