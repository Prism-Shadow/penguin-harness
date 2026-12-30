# Truncate

One line cut with an ellipsis at the end or in the middle, with the full text on hover.

Import from `@prismshadow/penguin-kit`: `Truncate`, `splitTail`, `splitName`, `middleCut`, `endKeepCount`.

## Props

- **Truncate** `position?: "end" | "middle"`, `tail?: "segment" | number`

## Usage

```tsx
import { Truncate } from "@prismshadow/penguin-kit"
```

```tsx
<Truncate position="middle">packages/kit/src/components/field.tsx</Truncate>
```

Give it a parent with a width: a flex row needs `min-w-0` on the item that holds it.
