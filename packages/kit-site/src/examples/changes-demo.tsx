import { FileDiffIcon, FilePenIcon, FilePlusIcon, FileXIcon } from "lucide-react"

import {
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemHint,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The files the running session changed (sessions.migrate in the shared demo data). A file with
// nothing removed is new.
const files = (sessions.migrate.files ?? []).map((file) => ({
  path: file.path,
  additions: file.added,
  deletions: file.removed,
  kind: file.removed === 0 ? "add" : file.added === 0 ? "delete" : "edit",
}))

const icons = { add: FilePlusIcon, edit: FilePenIcon, delete: FileXIcon }

export function ChangesDemo() {
  return (
    <Changes className="max-w-md">
      <ChangesHeader>
        <FileDiffIcon />
        <ChangesTitle>{files.length} files changed</ChangesTitle>
        <ChangesAction>
          <Button variant="ghost" size="xs">
            Review
          </Button>
        </ChangesAction>
      </ChangesHeader>
      <ChangesList foldAt={2}>
        {files.map((file) => {
          const Icon = icons[file.kind as keyof typeof icons]
          return (
            <ChangesItem key={file.path} render={<button type="button" />}>
              <ChangesItemIcon>
                <Icon />
              </ChangesItemIcon>
              <ChangesPath path={file.path} />
              <ChangesStat additions={file.additions} deletions={file.deletions} />
              <ChangesItemHint>Preview</ChangesItemHint>
            </ChangesItem>
          )
        })}
      </ChangesList>
    </Changes>
  )
}
