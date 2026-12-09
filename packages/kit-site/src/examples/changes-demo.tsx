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

const files = [
  { path: "app/api/chat/route.ts", additions: 24, deletions: 6, kind: "edit" },
  { path: "packages/web/src/components/chat/prompt-input-attachments.tsx", additions: 112, deletions: 0, kind: "add" },
  { path: "components/chat/composer.tsx", additions: 0, deletions: 87, kind: "delete" },
  { path: "lib/models.ts", additions: 3, deletions: 1, kind: "edit" },
  { path: "README.md", additions: 8, deletions: 2, kind: "edit" },
  { path: "package.json", additions: 1, deletions: 1, kind: "edit" },
]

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
      <ChangesList foldAt={3}>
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
