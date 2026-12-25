# Citation

A numbered reference in text that shows its source.

Import from `@prismshadow/penguin-kit`: `Citation`, `CitationTrigger`, `CitationContent`, `CitationSource`, `CitationTitle`, `CitationDescription`.

## Props

- **Citation** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `triggerId?: string`, `defaultTriggerId?: string`, `index?: number`, `href?: string`
- **CitationTrigger** `id?: string`, `payload?: unknown`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **CitationContent** `initialFocus?`, `finalFocus?`, `align?: "center" | "end" | "start"`, `anchor?`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `animateSize?: boolean`, `variant?: "default" | "surface"`
- **CitationSource** `icon?`

## Usage

```tsx
import {
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Citation index={1} href="https://en.wikipedia.org/wiki/Emperor_penguin">
  <CitationTrigger />
  <CitationContent>
    <CitationSource />
    <CitationTitle>Emperor penguin</CitationTitle>
    <CitationDescription>The male incubates the egg for around 65 to 75 days.</CitationDescription>
  </CitationContent>
</Citation>
```

`CitationSource` shows a globe and the host of `href`. Pass children to show the site’s name, and `icon` for its favicon. The kit doesn’t fetch favicons.

## A whole example

```tsx
import {
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
} from "@prismshadow/penguin-kit"

export function CitationDemo() {
  return (
    <p className="max-w-md text-sm leading-6">
      Emperor penguins breed in the coldest months, and the males keep the egg warm on their feet
      for about two months<Citation index={1} href="https://en.wikipedia.org/wiki/Emperor_penguin">
        <CitationTrigger />
        <CitationContent>
          <CitationSource />
          <CitationTitle>Emperor penguin</CitationTitle>
          <CitationDescription>
            The male incubates the egg for around 65 to 75 days, balancing it on his feet under a
            fold of skin, and eats nothing in that time.
          </CitationDescription>
        </CitationContent>
      </Citation>
      {". Colonies huddle together"}<Citation index={2} href="https://www.antarctica.gov.au/about-antarctica/animals/penguins/">
        <CitationTrigger />
        <CitationContent>
          <CitationSource>Australian Antarctic Program</CitationSource>
          <CitationTitle>Penguins</CitationTitle>
        </CitationContent>
      </Citation>
      {" to save heat."}
    </p>
  )
}
```
