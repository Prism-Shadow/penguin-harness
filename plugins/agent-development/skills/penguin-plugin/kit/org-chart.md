# Org Chart

Who reports to whom, as boxes joined by lines, fitted to any width.

Import from `@prismshadow/penguin-kit`: `OrgChart`, `orgChartLayout`.

## Props

- **OrgChart** `nodes: readonly T[]`

## Usage

```tsx
import { Item, ItemContent, ItemTitle, OrgChart } from "@prismshadow/penguin-kit"
```

```tsx
<OrgChart
  aria-label="Team"
  nodes={[{ id: "lead", children: [{ id: "design" }, { id: "docs" }] }]}
>
  {(person) => (
    <Item variant="outline" size="xs">
      <ItemContent>
        <ItemTitle>{person.id}</ItemTitle>
      </ItemContent>
    </Item>
  )}
</OrgChart>
```

Give the nodes the data your box needs: the function receives the whole node. Keep the name and the role in the box, and open the rest from it, for example in a [Popover](popover.md).

## A whole example

```tsx
import {
  AgentAvatar,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  OrgChart,
  Status,
} from "@prismshadow/penguin-kit"

interface Person {
  id: string
  name: string
  role: string
  working?: string
  children?: Person[]
}

const team: Person[] = [
  {
    id: "lead",
    name: "Mara",
    role: "Lead",
    children: [
      {
        id: "docs",
        name: "Ivo",
        role: "Documentation",
        working: "Writing the install guide",
        children: [
          { id: "translation", name: "Lin", role: "Translation" },
          { id: "review", name: "Sam", role: "Review" },
        ],
      },
      { id: "design", name: "Noor", role: "Design" },
      { id: "release", name: "Teo", role: "Release" },
    ],
  },
]

export function OrgChartDemo() {
  return (
    <OrgChart aria-label="Team" nodes={team} className="w-full">
      {(person) => (
        <Item variant="outline" size="xs">
          <ItemMedia>
            <AgentAvatar id={person.id} />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{person.name}</ItemTitle>
            <ItemDescription>{person.role}</ItemDescription>
            {person.working && (
              <Status variant="dot" status="running">
                {person.working}
              </Status>
            )}
          </ItemContent>
        </Item>
      )}
    </OrgChart>
  )
}
```
