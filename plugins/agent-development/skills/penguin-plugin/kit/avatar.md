# Avatar

A photo that falls back to a person glyph, or to a penguin for an Agent.

Import from `@prismshadow/penguin-kit`: `AgentAvatar`, `Avatar`, `AvatarImage`, `AvatarFallback`, `AvatarGroup`, `AvatarGroupCount`, `AvatarBadge`.

## Props

- **AgentAvatar** `id: string`, `src?: string`, `size?: "default" | "lg" | "sm" | "xs" | number`
- **Avatar** `size?: "default" | "lg" | "sm"`
- **AvatarImage** `onLoadingStatusChange?: (status: ImageLoadingStatus) => void`, `keepMounted?: boolean`
- **AvatarFallback** `delay?: number`, `kind?: "group" | "person"`
- **AvatarBadge** `variant?: "default" | "plain" | "success"`

## Usage

```tsx
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  AvatarBadge,
} from "@prismshadow/penguin-kit"
```

```tsx
<Avatar>
  <AvatarImage src="/avatars/02.png" />
  <AvatarFallback />
</Avatar>
```

## Composition

Use the following composition to build an `Avatar`:

```text
Avatar
├── AvatarImage
├── AvatarFallback
└── AvatarBadge
```

Use the following composition to build an `AvatarGroup`:

```text
AvatarGroup
├── Avatar
│   ├── AvatarImage
│   ├── AvatarFallback
│   └── AvatarBadge
├── Avatar
│   ├── AvatarImage
│   ├── AvatarFallback
│   └── AvatarBadge
└── AvatarGroupCount
```

## A whole example

```tsx
import { Avatar, AvatarFallback } from "@prismshadow/penguin-kit"

export function AvatarFallbackDemo() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar size="sm">
          <AvatarFallback />
        </Avatar>
        <Avatar>
          <AvatarFallback />
        </Avatar>
        <Avatar size="lg">
          <AvatarFallback />
        </Avatar>
      </div>
      <div className="flex items-center gap-3">
        <Avatar size="sm">
          <AvatarFallback kind="group" />
        </Avatar>
        <Avatar>
          <AvatarFallback kind="group" />
        </Avatar>
        <Avatar size="lg">
          <AvatarFallback kind="group" />
        </Avatar>
      </div>
    </div>
  )
}
```
