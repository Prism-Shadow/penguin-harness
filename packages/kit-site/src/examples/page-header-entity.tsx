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
          Release notes writer
          <Badge variant="secondary">v0.3.1</Badge>
        </PageHeaderTitle>
        <PageHeaderDescription>
          Drafts release notes from merged pull requests and the changelog.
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
