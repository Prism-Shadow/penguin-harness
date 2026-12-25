# Covered Pane

A cover over a pane that can’t be used now, such as a panel of an offline machine.

Import from `@prismshadow/penguin-kit`: `CoveredPane`.

## Props

- **CoveredPane** `cover?`, `coverClassName?: string`, `variant?: "fill" | "fit"`, `returnFocus?: () => HTMLElement | null | undefined`

## Usage

```tsx
import { Button, CoveredPane } from "@prismshadow/penguin-kit"
```

```tsx fragment
<CoveredPane
  className="h-64"
  cover={offline ? <Button variant="outline">Reconnect</Button> : null}
>
  <Terminal />
</CoveredPane>
```

A screen reader announces the cover when it comes and when its words change. Focus that was in the pane moves to the cover’s first control, and goes back when the cover leaves.

For files dragged over a region, use the overlay of [File Upload](file-upload.md).

## A whole example

```tsx
import * as React from "react"

import { Button, Card, CardContent, CoveredPane } from "@prismshadow/penguin-kit"

export function CoveredPaneDemo() {
  const [offline, setOffline] = React.useState(true)
  return (
    <Card className="w-full max-w-sm">
      <CardContent>
        <CoveredPane
          className="h-40"
          cover={
            offline ? (
              <div className="flex flex-col items-center gap-3 text-center text-sm">
                <p className="font-medium">The build machine is offline</p>
                <Button size="sm" variant="outline" onClick={() => setOffline(false)}>
                  Reconnect
                </Button>
              </div>
            ) : null
          }
        >
          <div className="flex h-full flex-col items-start justify-between text-sm">
            <p>3 files changed on the build machine.</p>
            <Button size="sm" variant="outline" onClick={() => setOffline(true)}>
              Disconnect
            </Button>
          </div>
        </CoveredPane>
      </CardContent>
    </Card>
  )
}
```
