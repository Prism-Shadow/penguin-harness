# Entity Card

A card for one plugin, model or agent in a grid.

Import from `@prismshadow/penguin-kit`: `EntityCard`, `EntityCardMedia`, `EntityCardContent`, `EntityCardTitle`, `EntityCardDescription`, `EntityCardFooter`, `EntityCardActions`, `entityCardVariants`, `entityCardMediaVariants`.

## Props

- **EntityCard** `orientation?: "horizontal" | "vertical"`
- **EntityCardMedia** `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`, `variant?: "icon" | "image"`

## Usage

```tsx
import {
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardMedia,
  EntityCardTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<EntityCard>
  <EntityCardMedia>
    <PuzzleIcon />
  </EntityCardMedia>
  <EntityCardContent>
    <EntityCardTitle render={<a href="/plugins/charts" />}>Charts</EntityCardTitle>
    <EntityCardDescription>Draws charts from data in the conversation.</EntityCardDescription>
  </EntityCardContent>
  <EntityCardActions>
    <Button variant="outline" size="sm">
      Configure
    </Button>
  </EntityCardActions>
</EntityCard>
```

## Composition

```text
EntityCard
├── EntityCardMedia
├── EntityCardContent
│   ├── EntityCardTitle
│   ├── EntityCardDescription
│   └── EntityCardFooter
└── EntityCardActions
```

The title is cut at one line and the description at two; hover shows the full text. Put a [Meta Line](meta-line.md) or [Badges](badge.md) in `EntityCardFooter`.

The footer goes in one of two places. Inside `EntityCardContent` it sits under the text, indented by the media. As a direct child of `EntityCard` it is a line of its own across the whole card, under the media and the text.

## A whole example

```tsx
import { CalendarDaysIcon, FileTextIcon } from "lucide-react"

import {
  EntityCard,
  EntityCardContent,
  EntityCardDescription,
  EntityCardMedia,
  EntityCardTitle,
} from "@prismshadow/penguin-kit"

export function EntityCardColor() {
  return (
    <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
      <EntityCard>
        <EntityCardMedia color="blue">
          <FileTextIcon />
        </EntityCardMedia>
        <EntityCardContent>
          <EntityCardTitle render={<button type="button" />}>Quarterly report</EntityCardTitle>
          <EntityCardDescription>A document with three charts.</EntityCardDescription>
        </EntityCardContent>
      </EntityCard>
      <EntityCard>
        <EntityCardMedia color="teal">
          <CalendarDaysIcon />
        </EntityCardMedia>
        <EntityCardContent>
          <EntityCardTitle render={<button type="button" />}>Spring meetup</EntityCardTitle>
          <EntityCardDescription>A calendar for the whole team.</EntityCardDescription>
        </EntityCardContent>
      </EntityCard>
    </div>
  )
}
```
