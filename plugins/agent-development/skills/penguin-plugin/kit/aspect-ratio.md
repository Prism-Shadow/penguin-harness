# Aspect Ratio

Keeps media at a fixed width-to-height ratio as it resizes.

Import from `@prismshadow/penguin-kit`: `AspectRatio`.

## Props

- **AspectRatio** `ratio: number`

## Usage

```tsx
import { AspectRatio } from "@prismshadow/penguin-kit"
```

```tsx
<AspectRatio ratio={16 / 9}>
  <img src="/photo.jpg" alt="Photo" className="size-full rounded-md object-cover" />
</AspectRatio>
```

## A whole example

```tsx
import { AspectRatio } from "@prismshadow/penguin-kit"

export default function AspectRatioDemo() {
  return (
    <AspectRatio ratio={16 / 9} className="w-full max-w-sm rounded-lg bg-muted">
      <img
        src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`}
        alt="An ice shelf at dusk"
        className="absolute inset-0 size-full rounded-lg object-cover dark:brightness-75"
      />
    </AspectRatio>
  )
}
```
