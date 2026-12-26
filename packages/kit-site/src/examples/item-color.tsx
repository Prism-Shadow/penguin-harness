import { FileTextIcon, KeyRoundIcon, WrenchIcon } from "lucide-react"

import { Item, ItemContent, ItemGroup, ItemMedia, ItemNext, ItemTitle } from "@prismshadow/penguin-kit"

const rows = [
  { name: "Instructions", value: "12 lines", icon: FileTextIcon, color: "blue" },
  { name: "Tools", value: "5 on", icon: WrenchIcon, color: "violet" },
  { name: "Keys", value: "2 saved", icon: KeyRoundIcon, color: "pink" },
] as const

export function ItemColor() {
  return (
    <ItemGroup variant="outline" className="w-full max-w-md">
      {rows.map((row) => (
        <Item key={row.name} render={<button type="button" />}>
          <ItemMedia color={row.color}>
            <row.icon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{row.name}</ItemTitle>
          </ItemContent>
          <ItemNext>{row.value}</ItemNext>
        </Item>
      ))}
    </ItemGroup>
  )
}
