import { PuzzleIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  Button,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

import { plugins } from "../blocks/demo-data"

export default function PageHeaderSize() {
  return (
    <div className="w-full max-w-md">
      <PageHeader size="sm">
        <PageHeaderMedia>
          <Avatar>
            <AvatarFallback>
              <PuzzleIcon />
            </AvatarFallback>
          </Avatar>
        </PageHeaderMedia>
        <PageHeaderContent>
          <PageHeaderTitle render={<h2 />}>{plugins.github.name}</PageHeaderTitle>
          <PageHeaderDescription>Plugin · reads issues and pull requests</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button size="sm" variant="outline">
            Configure
          </Button>
        </PageHeaderActions>
      </PageHeader>
    </div>
  )
}
