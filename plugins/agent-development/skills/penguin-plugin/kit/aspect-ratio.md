# Aspect Ratio

Keeps media at a fixed width-to-height ratio as it resizes.

Import from `@prismshadow/penguin-kit`: `AspectRatio`.

## Props

- **AspectRatio** `ratio: number`, `framed?: boolean`

## Usage

```tsx
import { AspectRatio } from "@prismshadow/penguin-kit"
```

```tsx
<AspectRatio ratio={16 / 9}>
  <img src="/harbour.jpg" alt="The harbour at low tide" className="size-full rounded-md object-cover" />
</AspectRatio>
```

## A whole example

```tsx
import { AspectRatio, Image } from "@prismshadow/penguin-kit"

/** A picture that keeps its room while it loads. The file lies in the app's `ui/` folder. */
export function Cover() {
  return (
    <AspectRatio ratio={16 / 9} className="w-full max-w-md">
      <Image src="harbour.webp" alt="The harbour at low tide" className="size-full object-cover" />
    </AspectRatio>
  )
}
```
