"use client"

import * as React from "react"
import { FileDiffIcon, FilePenIcon } from "lucide-react"

import {
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  Status,
} from "@prismshadow/penguin-kit"

const files = [
  { path: "src/auth/refresh.ts", additions: 2, deletions: 1 },
  { path: "src/api/client.ts", additions: 9, deletions: 2 },
  { path: "src/auth/refresh.test.ts", additions: 42, deletions: 0 },
]

type Decision = "kept" | "undone" | undefined

// Each file is kept or undone on its own; the header does all the rest at once.
export function PatternReviewChanges() {
  const [decided, setDecided] = React.useState<Record<string, Decision>>({})
  const open = files.filter((file) => !decided[file.path])
  const decideAll = (decision: Decision) =>
    setDecided((d) => Object.fromEntries(files.map((file) => [file.path, d[file.path] ?? decision])))

  return (
    <Changes className="w-full max-w-md">
      <ChangesHeader>
        <FileDiffIcon />
        <ChangesTitle>3 files changed</ChangesTitle>
        {open.length > 0 ? (
          <ChangesAction className="gap-1">
            <Button size="xs" variant="ghost" onClick={() => decideAll("undone")}>
              Undo all
            </Button>
            <Button size="xs" variant="outline" onClick={() => decideAll("kept")}>
              Keep all
            </Button>
          </ChangesAction>
        ) : null}
      </ChangesHeader>
      <ChangesList>
        {files.map((file) => {
          const decision = decided[file.path]
          return (
            <ChangesItem key={file.path} className="gap-2">
              <ChangesItemIcon>
                <FilePenIcon />
              </ChangesItemIcon>
              <ChangesPath path={file.path} />
              {decision ? (
                <Status status={decision === "kept" ? "success" : "stopped"} className="text-xs">
                  {decision === "kept" ? "Kept" : "Undone"}
                </Status>
              ) : (
                <>
                  <ChangesStat additions={file.additions} deletions={file.deletions} />
                  <Button size="xs" variant="ghost" onClick={() => setDecided((d) => ({ ...d, [file.path]: "undone" }))}>
                    Undo
                  </Button>
                  <Button size="xs" variant="outline" onClick={() => setDecided((d) => ({ ...d, [file.path]: "kept" }))}>
                    Keep
                  </Button>
                </>
              )}
            </ChangesItem>
          )
        })}
      </ChangesList>
    </Changes>
  )
}
