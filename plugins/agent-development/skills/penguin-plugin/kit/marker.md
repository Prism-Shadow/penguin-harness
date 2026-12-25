# Marker

A one-line note between messages, such as a status, an app event or a date.

Import from `@prismshadow/penguin-kit`: `Marker`, `MarkerIcon`, `MarkerContent`, `ShimmerText`, `markerVariants`.

## Props

- **Marker** `variant?: "border" | "default" | "separator"`

## Usage

```tsx
import {
  Marker,
  MarkerContent,
  MarkerIcon,
  Spinner,
} from "@prismshadow/penguin-kit"
```

```tsx
<Marker>
  <MarkerIcon>
    <CheckIcon />
  </MarkerIcon>
  <MarkerContent>Explored 6 files</MarkerContent>
</Marker>
```

## Composition

Use the following composition to build a marker:

```text
Marker
├── MarkerIcon
└── MarkerContent
```

## A whole example

```tsx
import { Marker, MarkerContent, MarkerIcon, Spinner } from "@prismshadow/penguin-kit"

export function MarkerStatusDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Marker role="status">
        <MarkerIcon>
          <Spinner />
        </MarkerIcon>
        <MarkerContent>Compacting conversation</MarkerContent>
      </Marker>
      <Marker variant="separator" role="status">
        <MarkerIcon>
          <Spinner />
        </MarkerIcon>
        <MarkerContent>Running tests</MarkerContent>
      </Marker>
    </div>
  )
}
```
