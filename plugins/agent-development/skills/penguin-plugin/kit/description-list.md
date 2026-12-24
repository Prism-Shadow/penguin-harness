# Description List

Label and value pairs, such as the details of a session, a machine or a release.

Import from `@prismshadow/penguin-kit`: `DescriptionList`, `DescriptionListItem`, `DescriptionListTerm`, `DescriptionListDetails`, `descriptionListVariants`.

## Props

- **DescriptionList** `variant?: "default" | "outline"`, `size?: "default" | "sm"`, `orientation?: "horizontal" | "vertical"`

## Usage

```tsx
import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"
```

```tsx
<DescriptionList>
  <DescriptionListItem>
    <DescriptionListTerm>Model</DescriptionListTerm>
    <DescriptionListDetails>Claude Opus 5.5</DescriptionListDetails>
  </DescriptionListItem>
</DescriptionList>
```

## Composition

```text
DescriptionList
└── DescriptionListItem
    ├── DescriptionListTerm
    └── DescriptionListDetails
```
