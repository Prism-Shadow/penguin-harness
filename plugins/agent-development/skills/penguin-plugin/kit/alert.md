# Alert

A message in the page that stays until the problem it reports is gone.

Import from `@prismshadow/penguin-kit`: `Alert`, `AlertBanner`, `AlertTitle`, `AlertDescription`, `AlertAction`, `alertVariants`.

## Props

- **Alert** `variant?: "default" | "destructive" | "info" | "success" | "warning"`
- **AlertBanner** `variant?: "default" | "destructive" | "info" | "success" | "warning"`, `side?: "bottom" | "top"`

## Usage

```tsx
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<Alert>
  <CheckCircle2Icon />
  <AlertTitle>Session finished</AlertTitle>
  <AlertDescription>
    Draft release notes for 0.3: 2 files changed.
  </AlertDescription>
  <AlertAction>
    <Button variant="outline">Review</Button>
  </AlertAction>
</Alert>
```

## Composition

Use the following composition to build an `Alert`:

```text
Alert (or AlertBanner)
├── Icon
├── AlertTitle
├── AlertDescription
└── AlertAction
```

## A whole example

```tsx
import { CheckCircle2Icon, InfoIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

export default function AlertDemo() {
  return (
    <div className="grid w-full max-w-md items-start gap-4">
      <Alert>
        <CheckCircle2Icon />
        <AlertTitle>Session finished</AlertTitle>
        <AlertDescription>
          “Draft release notes for 0.3” is ready to review.
        </AlertDescription>
      </Alert>
      <Alert>
        <InfoIcon />
        <AlertTitle>A newer model is available</AlertTitle>
        <AlertDescription>
          New sessions in this Project use it. Running sessions keep their
          model.
        </AlertDescription>
      </Alert>
    </div>
  )
}
```
