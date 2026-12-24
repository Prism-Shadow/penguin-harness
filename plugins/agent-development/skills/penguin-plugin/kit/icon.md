# Icon

Draws an icon by component, by name or from an image.

Import from `@prismshadow/penguin-kit`: `Icon`, `IconProvider`, `useIconSet`, `iconVariants`, `defaultIcons`.

## Props

- **Icon** `variant?: "default" | "image" | "mask"`, `size?: "default" | "lg" | "sm" | "xs"`, `name?`, `icon?: ComponentClass<SVGProps<SVGSVGElement>, any> | FunctionComponent<SVGProps<SVGSVGElement>>`, `src?: string`
- **IconProvider** `icons: IconSet`

## Usage

```tsx
import { Icon } from "@prismshadow/penguin-kit"
```

```tsx
<Icon name="settings" />
```

## A whole example

```tsx
import { PuzzleIcon } from "lucide-react"

import { Icon } from "@prismshadow/penguin-kit"

export function IconDemo() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-6 text-center">
      <figure className="flex flex-col items-center gap-2">
        <span className="flex items-center gap-2">
          <Icon name="search" />
          <Icon name="settings" />
        </span>
        <figcaption className="text-muted-foreground text-xs">Built in</figcaption>
      </figure>
      <figure className="flex flex-col items-center gap-2">
        <Icon icon={PuzzleIcon} />
        <figcaption className="text-muted-foreground text-xs">Lucide</figcaption>
      </figure>
      <figure className="flex flex-col items-center gap-2">
        <Icon src={`${import.meta.env.BASE_URL}images/plugin-mark.svg`} variant="mask" />
        <figcaption className="text-muted-foreground text-xs">SVG in text color</figcaption>
      </figure>
      <figure className="flex flex-col items-center gap-2">
        <Icon src={`${import.meta.env.BASE_URL}avatars/02.png`} className="rounded-sm" />
        <figcaption className="text-muted-foreground text-xs">Image</figcaption>
      </figure>
    </div>
  )
}
```
