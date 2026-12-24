# Plan

The agent’s plan, as a line with its progress that expands to its steps.

Import from `@prismshadow/penguin-kit`: `Plan`, `PlanHeader`, `PlanAction`, `PlanTrigger`, `PlanTitle`, `PlanProgress`, `PlanContent`, `PlanDescription`, `PlanSteps`, `PlanStep`, `PlanStepTitle`, `PlanFooter`.

## Props

- **Plan** `disabled?: boolean`, `onOpenChange?: (open: boolean) => void`, `defaultOpen?: boolean`, `variant?: "default" | "group"`, `sticky?: boolean`, `open?: `, `isStreaming?: boolean`
- **PlanHeader** `matched?: boolean`
- **PlanTrigger** `matched?: boolean`
- **PlanProgress** `done: number`, `total: number`
- **PlanContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`
- **PlanStep** `status?: "done" | "error" | "pending" | "running"`

## Usage

```tsx
import {
  Plan,
  PlanContent,
  PlanHeader,
  PlanProgress,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Plan>
  <PlanHeader>
    <PlanTitle>Plan: migrate settings forms to Field</PlanTitle>
    <PlanProgress done={3} total={4} />
  </PlanHeader>
  <PlanContent>
    <PlanSteps>
      <PlanStep status="done">
        <PlanStepTitle>Move settings/page.tsx to Field</PlanStepTitle>
      </PlanStep>
      <PlanStep status="running">
        <PlanStepTitle>Run pnpm test</PlanStepTitle>
      </PlanStep>
    </PlanSteps>
  </PlanContent>
</Plan>
```

## Composition

```text
Plan
├── PlanHeader
│   ├── PlanTitle
│   ├── PlanProgress (or PlanDescription)
│   └── PlanAction
├── PlanContent
│   ├── PlanDescription
│   └── PlanSteps
│       └── PlanStep
│           └── PlanStepTitle
└── PlanFooter
```
