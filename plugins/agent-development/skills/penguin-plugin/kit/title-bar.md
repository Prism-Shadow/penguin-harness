# Title Bar

A desktop window’s own title bar, which drags the window and holds the app’s controls.

Import from `@prismshadow/penguin-kit`: `TitleBar`, `TitleBarTitle`, `TitleBarControls`, `TitleBarControl`, `titleBarControlVariants`, `useTitleBarPlatform`.

## Props

- **TitleBar** `platform?: "linux" | "mac" | "windows"`, `reserveControls?: boolean`
- **TitleBarTitle** `align?: "center" | "start"`
- **TitleBarControls** `platform?: "linux" | "mac" | "windows"`
- **TitleBarControl** `action: "close" | "maximize" | "minimize" | "restore"`

## Usage

```tsx
import {
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
// Your desktop shell's bridge (Electron preload); the kit only draws the buttons.
declare const desktop: { minimize(): void; toggleMaximize(): void; close(): void }

export function WindowTitleBar() {
  return (
    <TitleBar platform="windows">
      <TitleBarTitle>PenguinHarness</TitleBarTitle>
      <TitleBarControls>
        <TitleBarControl action="minimize" onClick={() => desktop.minimize()} />
        <TitleBarControl action="maximize" onClick={() => desktop.toggleMaximize()} />
        <TitleBarControl action="close" onClick={() => desktop.close()} />
      </TitleBarControls>
    </TitleBar>
  )
}
```

## Composition

```text
TitleBar
├── Button (sidebar toggle, back, forward)
├── TitleBarTitle
└── TitleBarControls
    ├── TitleBarControl action="minimize"
    ├── TitleBarControl action="maximize" | "restore"
    └── TitleBarControl action="close"
```

## A whole example

```tsx
import * as React from "react"
import { ArrowLeftIcon, ArrowRightIcon, PanelLeftIcon } from "lucide-react"

import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

export default function TitleBarDemo() {
  const [maximized, setMaximized] = React.useState(false)
  return (
    <div className="w-full max-w-3xl overflow-hidden rounded-xl border">
      <TitleBar platform="windows">
        <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
          <PanelLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Back">
          <ArrowLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled>
          <ArrowRightIcon />
        </Button>
        <TitleBarTitle className="ps-1">PenguinHarness</TitleBarTitle>
        <TitleBarControls>
          <TitleBarControl action="minimize" />
          <TitleBarControl
            action={maximized ? "restore" : "maximize"}
            onClick={() => setMaximized((m) => !m)}
          />
          <TitleBarControl action="close" />
        </TitleBarControls>
      </TitleBar>
      <div className="bg-background h-40 border-t" />
    </div>
  )
}
```
