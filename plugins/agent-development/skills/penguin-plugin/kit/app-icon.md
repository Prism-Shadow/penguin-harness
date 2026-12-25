# App Icon

An app’s or a plugin’s full-colour icon, the same in every theme.

Import from `@prismshadow/penguin-kit`: `AppIcon`, `AppIconOwned`, `APP_ICON_FILES`.

## Props

- **AppIcon** `app?: string`, `plugin?: string`, `image?: string`, `mark?: ComponentClass<SVGProps<SVGSVGElement>, any> | FunctionComponent<SVGProps<SVGSVGElement>>`, `hue?: "blue" | "graphite" | "green" | "orange" | "purple" | "red" | "sky" | "teal"`, `size?: number`
- **AppIconOwned** `owner`

## Usage

```tsx
import { AppIcon } from "@prismshadow/penguin-kit"
```

```tsx
<AppIcon app="models" />
```

## A whole example

```tsx
import { AppIcon } from "@prismshadow/penguin-kit"

/** Apps the product ships, by app id: each wears its own drawing. */
const apps = ["models", "plugins", "machines", "usage", "terminal", "use-bento-slides/slides", "multimodal-tools/images", "penguin-support/support"]

export function AppIconDemo() {
  return (
    <div className="grid grid-cols-4 gap-4">
      {apps.map((app) => (
        <AppIcon key={app} app={app} size={56} />
      ))}
    </div>
  )
}
```
