# Section

A titled part of a page, with a rule under its title instead of a box around it.

Import from `@prismshadow/penguin-kit`: `Section`, `SectionHeader`, `SectionTitle`, `SectionDescription`, `SectionAction`, `SectionContent`.

## Usage

```tsx
import {
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Section>
  <SectionHeader>
    <SectionTitle>Machines</SectionTitle>
  </SectionHeader>
  <SectionContent>…</SectionContent>
</Section>
```

## Composition

```text
Section
├── SectionHeader
│   ├── SectionTitle
│   ├── SectionDescription
│   └── SectionAction
└── SectionContent
```
