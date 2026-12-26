# Avatar

A photo that falls back to a person glyph, or to a penguin for an Agent.

Import from `@prismshadow/penguin-kit`: `AgentAvatar`, `Avatar`, `AvatarImage`, `AvatarFallback`, `AvatarGroup`, `AvatarGroupCount`, `AvatarBadge`.

## Props

- **AgentAvatar** `id: string`, `src?: string`, `size?: "default" | "lg" | "sm" | "xs" | number`
- **Avatar** `size?: "default" | "lg" | "sm"`
- **AvatarImage** `onLoadingStatusChange?: (status: ImageLoadingStatus) => void`, `keepMounted?: boolean`
- **AvatarFallback** `delay?: number`, `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`, `kind?: "group" | "person"`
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

## Color

Give the default glyph a `color` where teams or people without a picture stand together. `kindColorOf(id)` keeps it the same everywhere. This differs from shadcn/ui.

## A whole example

```tsx
import { Avatar, AvatarFallback, kindColorOf } from "@prismshadow/penguin-kit"

const teams = [
  { id: "team-design", name: "Design" },
  { id: "team-support", name: "Support" },
  { id: "team-events", name: "Events" },
]

export function AvatarColor() {
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      {teams.map((team) => (
        <span key={team.id} className="flex items-center gap-2">
          <Avatar>
            <AvatarFallback kind="group" color={kindColorOf(team.id)} />
          </Avatar>
          {team.name}
        </span>
      ))}
    </div>
  )
}
```
