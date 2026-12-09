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
    username: "shadcn",
    avatar: `${import.meta.env.BASE_URL}avatars/02.png`,
    email: "shadcn@vercel.com",
  },
  {
    username: "maxleiter",
    avatar: `${import.meta.env.BASE_URL}avatars/03.png`,
    email: "maxleiter@vercel.com",
  },
  {
    username: "evilrabbit",
    avatar: `${import.meta.env.BASE_URL}avatars/10.png`,
    email: "evilrabbit@vercel.com",
  },
]

export function ItemGroupExample() {
  return (
    <ItemGroup className="max-w-sm">
      {people.map((person, index) => (
        <Item key={person.username} variant="outline">
          <ItemMedia>
            <Avatar>
              <AvatarImage src={person.avatar} className="grayscale" />
              <AvatarFallback>{person.username.charAt(0)}</AvatarFallback>
            </Avatar>
          </ItemMedia>
          <ItemContent className="gap-1">
            <ItemTitle>{person.username}</ItemTitle>
            <ItemDescription>{person.email}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label={`Invite ${person.username}`}
            >
              <PlusIcon />
            </Button>
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  )
}
