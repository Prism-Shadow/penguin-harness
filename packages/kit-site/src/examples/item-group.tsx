import * as React from "react"
import { PlusIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const people = [
  {
    name: "Mira Chen",
    avatar: `${import.meta.env.BASE_URL}avatars/02.png`,
    email: "mira@example.com",
  },
  {
    name: "Leo Park",
    avatar: `${import.meta.env.BASE_URL}avatars/03.png`,
    email: "leo@example.com",
  },
  {
    name: "Ada Wu",
    avatar: `${import.meta.env.BASE_URL}avatars/10.png`,
    email: "ada@example.com",
  },
]

export function ItemGroupExample() {
  return (
    <ItemGroup className="max-w-sm">
      {people.map((person, index) => (
        <Item key={person.name} variant="outline">
          <ItemMedia>
            <Avatar>
              <AvatarImage src={person.avatar} className="grayscale" />
              <AvatarFallback>{person.name.charAt(0)}</AvatarFallback>
            </Avatar>
          </ItemMedia>
          <ItemContent className="gap-1">
            <ItemTitle>{person.name}</ItemTitle>
            <ItemDescription>{person.email}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label={`Add ${person.name} to the reviewers`}
            >
              <PlusIcon />
            </Button>
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  )
}
