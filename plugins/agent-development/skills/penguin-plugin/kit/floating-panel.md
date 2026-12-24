# Floating Panel

A panel in a corner of the window that leaves the page usable.

Import from `@prismshadow/penguin-kit`: `FloatingPanel`, `FloatingPanelTrigger`, `FloatingPanelClose`, `FloatingPanelContent`, `FloatingPanelHeader`, `FloatingPanelTitle`, `FloatingPanelDescription`, `FloatingPanelBody`, `FloatingPanelFooter`.

## Props

- **FloatingPanel** `open?: boolean`, `defaultOpen?: boolean`, `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **FloatingPanelTrigger** `payload?: unknown`, `id?: string`
- **FloatingPanelContent** `initialFocus?`, `finalFocus?`, `placement?: "bottom-left" | "bottom-right" | "top-left" | "top-right"`, `resizable?: boolean`, `showCloseButton?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`

## Usage

```tsx
import {
  Button,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelHeader,
  FloatingPanelTitle,
  FloatingPanelTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<FloatingPanel>
  <FloatingPanelTrigger render={<Button variant="outline" />}>Open</FloatingPanelTrigger>
  <FloatingPanelContent>
    <FloatingPanelHeader>
      <FloatingPanelTitle>Task output</FloatingPanelTitle>
    </FloatingPanelHeader>
    <FloatingPanelBody>…</FloatingPanelBody>
  </FloatingPanelContent>
</FloatingPanel>
```

## Composition

```text
FloatingPanel
├── FloatingPanelTrigger
└── FloatingPanelContent
    ├── FloatingPanelHeader
    │   ├── FloatingPanelTitle
    │   └── FloatingPanelDescription
    ├── FloatingPanelBody
    └── FloatingPanelFooter
```

## A whole example

```tsx
import * as React from "react"
import { MessageSquarePlusIcon } from "lucide-react"

import {
  Button,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelDescription,
  FloatingPanelFooter,
  FloatingPanelHeader,
  FloatingPanelTitle,
  FloatingPanelTrigger,
  Textarea,
} from "@prismshadow/penguin-kit"

export default function FloatingPanelDemo() {
  // The panel pins to this box's corner instead of the window's.
  const [stage, setStage] = React.useState<HTMLDivElement | null>(null)
  return (
    <div ref={setStage} className="relative h-[28rem] w-full max-w-3xl overflow-hidden rounded-xl border bg-background p-4">
      <FloatingPanel defaultOpen>
        <div className="flex max-w-sm flex-col gap-2 text-sm">
          <p className="font-medium">Fix the flaky upload test</p>
          <p className="text-muted-foreground">Running the upload test…</p>
          <FloatingPanelTrigger render={<Button variant="outline" className="mt-2 w-fit" />}>
            <MessageSquarePlusIcon />
            Ask on the side
          </FloatingPanelTrigger>
        </div>
        {stage && (
          <FloatingPanelContent container={stage} initialFocus={(type) => Boolean(type)} className="absolute h-72 w-80 min-w-0 max-w-[calc(100%-2rem)]">
            <FloatingPanelHeader>
              <FloatingPanelTitle>Side question</FloatingPanelTitle>
              <FloatingPanelDescription>The running chat isn’t interrupted.</FloatingPanelDescription>
            </FloatingPanelHeader>
            <FloatingPanelBody className="flex flex-col gap-3">
              <p>Why does the upload test only fail in CI?</p>
              <p className="text-muted-foreground">
                The test clicks Upload before the file input is attached, and CI’s slower runners expose it.
                Wait for the input in the test.
              </p>
            </FloatingPanelBody>
            <FloatingPanelFooter>
              <Textarea placeholder="Ask a follow-up…" aria-label="Follow-up" className="min-h-9 flex-1" rows={1} />
              <Button size="sm">Send</Button>
            </FloatingPanelFooter>
          </FloatingPanelContent>
        )}
      </FloatingPanel>
    </div>
  )
}
```
