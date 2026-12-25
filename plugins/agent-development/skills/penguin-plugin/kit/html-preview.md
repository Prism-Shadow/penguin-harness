# HTML Preview

Runs an HTML page in a sandboxed frame, with a toggle to its source.

Import from `@prismshadow/penguin-kit`: `HtmlPreview`, `HtmlPreviewHeader`, `HtmlPreviewTitle`, `HtmlPreviewActions`, `HtmlPreviewToggle`, `HtmlPreviewContent`.

## Props

- **HtmlPreview** `value?: "preview" | "source"`, `defaultValue?: "preview" | "source"`, `onValueChange?: (value: Mode) => void`
- **HtmlPreviewToggle** `defaultValue?: readonly string[]`, `disabled?: boolean`, `variant?: "default" | "outline" | "solid"`, `size?: "default" | "icon" | "icon-sm" | "lg" | "sm" | "xs"`, `align?: "center" | "start"`, `touch?: boolean`, `orientation?: "horizontal" | "vertical"`, `multiple?: boolean`, `spacing?: number`, `loopFocus?: boolean`
- **HtmlPreviewContent** `title?: string`, `streaming?: boolean`, `sandbox?: string`

## Usage

```tsx
import {
  HtmlPreview,
  HtmlPreviewActions,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
  HtmlPreviewToggle,
} from "@prismshadow/penguin-kit"
```

```tsx fragment
<HtmlPreview>
  <HtmlPreviewHeader>
    <HtmlPreviewTitle>report.html</HtmlPreviewTitle>
    <HtmlPreviewToggle className="ms-auto" />
  </HtmlPreviewHeader>
  <HtmlPreviewContent>{html}</HtmlPreviewContent>
</HtmlPreview>
```

## Composition

```text
HtmlPreview
├── HtmlPreviewHeader
│   ├── HtmlPreviewTitle
│   ├── HtmlPreviewToggle
│   └── HtmlPreviewActions
└── HtmlPreviewContent
```

## A whole example

```tsx
import * as React from "react"
import { RotateCcwIcon } from "lucide-react"
import {
  Button,
  HtmlPreview,
  HtmlPreviewActions,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
} from "@prismshadow/penguin-kit"

const html = `<!doctype html>
<html>
  <body style="font: 15px system-ui; margin: 24px">
    <button id="b">Clicked 0 times</button>
    <script>
      let n = 0
      b.onclick = () => (b.textContent = "Clicked " + ++n + " times")
    </script>
  </body>
</html>`

export function HtmlPreviewStreaming() {
  const [length, setLength] = React.useState(0)
  React.useEffect(() => {
    if (length >= html.length) return
    const timer = setTimeout(() => setLength((l) => l + 6), 30)
    return () => clearTimeout(timer)
  }, [length])
  const streaming = length < html.length

  return (
    <HtmlPreview className="w-full max-w-md">
      <HtmlPreviewHeader>
        <HtmlPreviewTitle>counter.html</HtmlPreviewTitle>
        <HtmlPreviewActions>
          <Button variant="ghost" size="icon-xs" aria-label="Replay" onClick={() => setLength(0)}>
            <RotateCcwIcon />
          </Button>
        </HtmlPreviewActions>
      </HtmlPreviewHeader>
      <HtmlPreviewContent streaming={streaming}>{html.slice(0, length)}</HtmlPreviewContent>
    </HtmlPreview>
  )
}
```
