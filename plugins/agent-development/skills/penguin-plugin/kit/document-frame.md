# Document Frame

A PDF or a web page in the frame of a preview.

Import from `@prismshadow/penguin-kit`: `DocumentFrame`.

## Props

- **DocumentFrame** `variant?: "default" | "page"`, `title: string`

## Usage

```tsx
import { DocumentFrame } from "@prismshadow/penguin-kit"
```

```tsx
<DocumentFrame src="/files/report.pdf" title="report.pdf" />
```

It fills the height of its parent and is at least 24rem tall.

## A whole example

```tsx
import { DocumentFrame } from "@prismshadow/penguin-kit"

const page = `<!doctype html><html lang="en"><title>Release report</title><body><h1>Release report</h1><p>42 changes, 3 of them breaking.</p></body></html>`

export function DocumentFrameDemo() {
  return <DocumentFrame variant="page" srcDoc={page} title="report.html" sandbox="" className="max-w-lg" />
}
```
