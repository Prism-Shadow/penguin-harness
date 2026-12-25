# Direction

Sets left-to-right or right-to-left for the kit’s components in a subtree.

Import from `@prismshadow/penguin-kit`: `DirectionProvider`.

## Props

- **DirectionProvider** `direction?: "ltr" | "rtl"`

## Usage

```tsx
import { DirectionProvider } from "@prismshadow/penguin-kit"
```

```tsx
<html dir="rtl">
  <body>
    <DirectionProvider direction="rtl">
      {/* Your app content */}
    </DirectionProvider>
  </body>
</html>
```
