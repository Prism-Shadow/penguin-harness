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
