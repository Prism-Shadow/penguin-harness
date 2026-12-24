# Changes

The card that lists the files a task touched, with what changed in each.

Import from `@prismshadow/penguin-kit`: `Changes`, `ChangesHeader`, `ChangesTitle`, `ChangesAction`, `ChangesList`, `ChangesItem`, `ChangesItemIcon`, `ChangesPath`, `ChangesStat`, `ChangesItemHint`.

## Props

- **ChangesList** `foldAt?: number`, `defaultOpen?: boolean`
- **ChangesPath** `path: string`
- **ChangesStat** `additions?: number`, `deletions?: number`

## Usage

```tsx
import {
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Changes>
  <ChangesHeader>
    <FileDiffIcon />
    <ChangesTitle>3 files changed</ChangesTitle>
  </ChangesHeader>
  <ChangesList foldAt={3}>
    <ChangesItem>
      <ChangesItemIcon>
        <FilePenIcon />
      </ChangesItemIcon>
      <ChangesPath path="app/api/chat/route.ts" />
      <ChangesStat additions={24} deletions={6} />
    </ChangesItem>
  </ChangesList>
</Changes>
```

## Composition

```text
Changes
├── ChangesHeader
│   ├── ChangesTitle
│   └── ChangesAction
└── ChangesList
    └── ChangesItem
        ├── ChangesItemIcon
        ├── ChangesPath
        ├── ChangesStat
        └── ChangesItemHint
```
