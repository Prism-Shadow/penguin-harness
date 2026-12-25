import { CircleDotIcon, CircleSlashIcon } from "lucide-react"

import {
  GlideHighlight,
  ItemActions,
  ItemButton,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const issues = [
  { title: "Fix the sign-in page", state: "In progress", icon: CircleDotIcon },
  { title: "Renew the certificate", state: "Blocked", icon: CircleSlashIcon },
]

export function ItemButtonDemo() {
  return (
    <GlideHighlight render={<ItemGroup className="w-full max-w-md gap-1" />}>
      {issues.map(({ title, state, icon: Icon }) => (
        <ItemButton key={title} size="sm">
          <ItemMedia variant="icon">
            <Icon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{title}</ItemTitle>
          </ItemContent>
          <ItemActions className="text-muted-foreground">{state}</ItemActions>
        </ItemButton>
      ))}
    </GlideHighlight>
  )
}
