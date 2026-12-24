# Avatar

A photo that falls back to a person glyph, or to a penguin for an Agent.

Import from `@prismshadow/penguin-kit`: `AgentAvatar`, `Avatar`, `AvatarImage`, `AvatarFallback`, `AvatarGroup`, `AvatarGroupCount`, `AvatarBadge`.

## Props

- **AgentAvatar** `id: string`, `src?: string`, `size?: "default" | "lg" | "sm" | number`
- **Avatar** `size?: "default" | "lg" | "sm"`
- **AvatarImage** `onLoadingStatusChange?: (status: ImageLoadingStatus) => void`, `keepMounted?: boolean`
- **AvatarFallback** `delay?: number`, `kind?: "group" | "person"`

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
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export function AvatarWithBadge() {
  return (
    <Avatar>
      <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Lin" />
      <AvatarFallback />
      <AvatarBadge className="bg-success" />
    </Avatar>
  )
}
```
