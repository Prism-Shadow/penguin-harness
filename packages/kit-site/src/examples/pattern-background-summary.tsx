import { CircleCheckIcon, FileDiffIcon, FilePenIcon } from "lucide-react"

import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  Status,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run changed these three files.
const files = tokenRefresh.files.map((f) => ({ path: f.path, additions: f.added, deletions: f.removed }))

// What a person returns to: the files that changed and the check that ran, with the steps one
// click away instead of on top.
export function PatternBackgroundSummary() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Fix token refresh</CardTitle>
        <CardAction>
          <Status status="success">Finished in 14 min</Status>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Changes>
          <ChangesHeader>
            <FileDiffIcon />
            <ChangesTitle>3 files changed</ChangesTitle>
          </ChangesHeader>
          <ChangesList>
            {files.map((file) => (
              <ChangesItem key={file.path}>
                <ChangesItemIcon>
                  <FilePenIcon />
                </ChangesItemIcon>
                <ChangesPath path={file.path} />
                <ChangesStat additions={file.additions} deletions={file.deletions} />
              </ChangesItem>
            ))}
          </ChangesList>
        </Changes>
        <span className="text-muted-foreground flex items-center gap-1.5 text-sm">
          <CircleCheckIcon className="text-success size-4" />
          All 24 tests pass
        </span>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="ghost">Show all 86 steps</Button>
        <Button>Review changes</Button>
      </CardFooter>
    </Card>
  )
}
