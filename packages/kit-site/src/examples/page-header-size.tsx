import { PuzzleIcon } from "lucide-react"

import {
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
    <div className="bg-card w-full max-w-md rounded-xl border p-4">
      <PageHeader size="sm">
        <PageHeaderMedia>
          <div className="bg-muted flex size-9 items-center justify-center rounded-lg">
            <PuzzleIcon className="size-4" />
          </div>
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
