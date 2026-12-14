import { Plus } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { teammateList, teammates } from "../blocks/demo-data"

const { leo, ada } = teammates
const picture = (src: string) => `${import.meta.env.BASE_URL}${src}`

export function ItemAvatar() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <Item variant="outline">
        <ItemMedia>
          <Avatar className="size-10">
            <AvatarImage src={picture(ada.avatar)} alt="" />
            <AvatarFallback />
          </Avatar>
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{ada.name}</ItemTitle>
          <ItemDescription>{`Last active ${ada.lastActive.en}`}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button
            size="icon-sm"
            variant="outline"
            className="rounded-full"
            aria-label="Add to the Project"
          >
            <Plus />
          </Button>
        </ItemActions>
      </Item>
      <Item variant="outline">
        <ItemMedia>
          {/* One avatar on a phone, where the group's overlap would pull the text under it. */}
          <AvatarGroup className="max-sm:space-x-0 *:data-[slot=avatar]:grayscale">
            <Avatar>
              <AvatarImage src={picture(leo.avatar)} alt={leo.name} />
              <AvatarFallback />
            </Avatar>
            <Avatar className="hidden sm:flex">
              <AvatarImage src={picture(ada.avatar)} alt={ada.name} />
              <AvatarFallback />
            </Avatar>
            <Avatar className="hidden sm:flex">
              <AvatarFallback />
            </Avatar>
          </AvatarGroup>
        </ItemMedia>
        <ItemContent className="basis-56">
          <ItemTitle>{`${teammateList.length} teammates not invited`}</ItemTitle>
          <ItemDescription>
            Mira, Leo and Ada can’t see this Project yet.
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button size="sm" variant="outline">
            Invite them
          </Button>
        </ItemActions>
      </Item>
    </div>
  )
}
