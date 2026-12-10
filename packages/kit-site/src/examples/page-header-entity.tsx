import { BotIcon, CopyIcon, MoreHorizontalIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

import { agents, models } from "../blocks/demo-data"

export default function PageHeaderEntity() {
  return (
    <PageHeader className="w-full max-w-3xl">
      <PageHeaderMedia>
        <Avatar size="lg">
          <AvatarFallback>
            <BotIcon />
          </AvatarFallback>
        </Avatar>
      </PageHeaderMedia>
      <PageHeaderContent>
        <PageHeaderTitle>
          Reviewer
          <Badge variant="secondary">{models[agents.reviewer.model].name}</Badge>
        </PageHeaderTitle>
        <PageHeaderDescription>
          Reviews every pull request before it merges.
        </PageHeaderDescription>
      </PageHeaderContent>
      <PageHeaderActions>
        <Button variant="outline">
          <CopyIcon />
          Duplicate
        </Button>
        <Button variant="ghost" size="icon" aria-label="More actions">
          <MoreHorizontalIcon />
        </Button>
      </PageHeaderActions>
    </PageHeader>
  )
}
