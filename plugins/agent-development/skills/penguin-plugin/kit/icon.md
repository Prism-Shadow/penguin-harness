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
import { Icon } from "@prismshadow/penguin-kit"

const SIZES = [
  { size: "xs", px: "12px" },
  { size: "sm", px: "14px" },
  { size: "default", px: "16px" },
  { size: "lg", px: "20px" },
] as const

export function IconSize() {
  return (
    <div className="flex items-end gap-6">
      {SIZES.map(({ size, px }) => (
        <div key={size} className="flex flex-col items-center gap-2">
          <Icon name="settings" size={size} />
          <span className="text-xs text-muted-foreground tabular-nums">{px}</span>
        </div>
      ))}
    </div>
  )
}
```
