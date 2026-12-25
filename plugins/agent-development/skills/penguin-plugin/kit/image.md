# Image

An image with a loading placeholder, a failed state and a lightbox.

Import from `@prismshadow/penguin-kit`: `Image`, `ImageGrid`, `ImageLightbox`, `ImageLightboxTrigger`, `ImageLightboxContent`, `imageVariants`.

## Props

- **Image** `variant?: "default" | "ghost" | "outline"`, `alt: string`, `fit?: "contain" | "cover"`
- **ImageLightbox** `open?: boolean`, `defaultOpen?: boolean`, `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **ImageLightboxTrigger** `payload?: unknown`, `id?: string`
- **ImageLightboxContent** `initialFocus?`, `finalFocus?`, `src: string`, `alt: string`

## Usage

```tsx
import { Image } from "@prismshadow/penguin-kit"
```

```tsx
<Image src="/screenshot.png" alt="The settings page" className="aspect-video w-full" />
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
