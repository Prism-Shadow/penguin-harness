# Destination Grid

Large cards for the places a person goes to, an app library’s grid.

Import from `@prismshadow/penguin-kit`: `DestinationGrid`, `DestinationItem`, `DestinationCard`, `DestinationCardTitle`, `DestinationCardIcon`, `DestinationCardBadge`, `DestinationCardNote`, `DestinationCardSkeleton`.

## Props

- **DestinationCard** `hint?: string`
- **DestinationCardSkeleton** `iconSize?: number`

## Usage

```tsx
import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit"
```

```tsx
<DestinationGrid aria-label="Apps">
  <DestinationItem>
    <DestinationCard render={<a href="/models" />}>
      <DestinationCardTitle>Models</DestinationCardTitle>
      <DestinationCardIcon>
        <AppIcon app="models" size={40} />
      </DestinationCardIcon>
    </DestinationCard>
  </DestinationItem>
</DestinationGrid>
```

## Composition

```text
DestinationGrid
└── DestinationItem
    └── DestinationCard
        ├── DestinationCardTitle
        ├── DestinationCardIcon
        ├── DestinationCardNote
        └── DestinationCardBadge
```

Use it where every item is a place to open, named in a few words. A list with descriptions, figures or actions on each row is an [Item](item.md) list or an [Entity Card](entity-card.md) grid instead.

The grid shows a cut name whole in a tooltip, so do not wrap a card in a `Tooltip` of your own.

## A whole example

```tsx
import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardNote,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit"

const places = [
  { app: "models", title: "Models" },
  { app: "plugins", title: "Plugins", note: "3 updates" },
  { app: "machines", title: "Machines" },
  { app: "usage", title: "Cost Center" },
  { app: "terminal", title: "Terminal" },
  { app: "use-bento-slides/slides", title: "AI Slides" },
]

export function DestinationGridDemo() {
  return (
    <DestinationGrid aria-label="Apps" className="w-full max-w-2xl">
      {places.map((place) => (
        <DestinationItem key={place.app}>
          <DestinationCard aria-label={place.note ? `${place.title}, ${place.note}` : undefined}>
            <DestinationCardTitle>{place.title}</DestinationCardTitle>
            <DestinationCardIcon>
              <AppIcon app={place.app} size={28} />
            </DestinationCardIcon>
            {place.note && <DestinationCardNote>{place.note}</DestinationCardNote>}
          </DestinationCard>
        </DestinationItem>
      ))}
    </DestinationGrid>
  )
}
```
