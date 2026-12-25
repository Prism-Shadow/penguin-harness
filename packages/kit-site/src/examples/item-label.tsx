import { Checkbox, Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

const skills = [
  { name: "Write release notes" },
  { name: "Review a pull request" },
  { name: "Deploy the site", off: true },
]

export function ItemLabel() {
  return (
    <ItemGroup variant="outline" aria-label="Skills" className="w-full max-w-sm">
      {skills.map(({ name, off }) => (
        <Item key={name} size="sm" render={<label />}>
          <Checkbox disabled={off} />
          <ItemContent>
            <ItemTitle>{name}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
