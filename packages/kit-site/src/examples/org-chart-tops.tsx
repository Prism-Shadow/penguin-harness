import { Item, ItemContent, ItemDescription, ItemTitle, OrgChart } from "@prismshadow/penguin-kit"

const people = [
  { id: "a", name: "Ada", role: "Support" },
  { id: "b", name: "Bo", role: "Testing" },
]

export function OrgChartTops() {
  return (
    <OrgChart aria-label="Without a manager" nodes={people} className="w-full">
      {(person) => (
        <Item variant="outline" size="xs">
          <ItemContent>
            <ItemTitle>{person.name}</ItemTitle>
            <ItemDescription>{person.role}</ItemDescription>
          </ItemContent>
        </Item>
      )}
    </OrgChart>
  )
}
