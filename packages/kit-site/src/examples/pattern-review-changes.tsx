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

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run changed these three files.
const files = tokenRefresh.files.map((f) => ({ path: f.path, additions: f.added, deletions: f.removed }))

type Decision = "kept" | "undone" | undefined

// Each file is kept or undone on its own; the header does all the rest at once. A decision can be
// changed, and the focus moves to the control that replaces the one just used.
export function PatternReviewChanges() {
  const [decided, setDecided] = React.useState<Record<string, Decision>>({})
  const [last, setLast] = React.useState<string>()
  const open = files.filter((file) => !decided[file.path])
  const decide = (path: string, decision: Decision) => {
    setDecided((d) => ({ ...d, [path]: decision }))
    // Focus moves to the control that replaces the one pressed.
    setLast(decision ? path : "again:" + path)
  }
  const decideAll = (decision: Decision) => {
    setDecided((d) => Object.fromEntries(files.map((file) => [file.path, d[file.path] ?? decision])))
    setLast("all")
  }

  return (
    <Changes className="w-full max-w-md">
      <ChangesHeader>
        <FileDiffIcon />
        <ChangesTitle>3 files changed</ChangesTitle>
        {open.length > 0 ? (
          <ChangesAction className="gap-1">
            <Button size="xs" variant="ghost" autoFocus={last === "again:all"} onClick={() => decideAll("undone")}>
              Undo all
            </Button>
            <Button size="xs" variant="outline" onClick={() => decideAll("kept")}>
              Keep all
            </Button>
          </ChangesAction>
        ) : (
          <ChangesAction>
            <Button
              size="xs"
              variant="ghost"
              autoFocus={last === "all"}
              onClick={() => {
                setDecided({})
                setLast("again:all")
              }}
            >
              Review again
            </Button>
          </ChangesAction>
        )}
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
                <>
                  <Status status={decision === "kept" ? "success" : "idle"} className="text-xs">
                    {decision === "kept" ? "Kept" : "Undone"}
                  </Status>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`Decide again on ${file.path}`}
                    autoFocus={last === file.path}
                    onClick={() => decide(file.path, undefined)}
                  >
                    Decide again
                  </Button>
                </>
              ) : (
                <>
                  <ChangesStat additions={file.additions} deletions={file.deletions} />
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`Undo ${file.path}`}
                    autoFocus={last === "again:" + file.path}
                    onClick={() => decide(file.path, "undone")}
                  >
                    Undo
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    aria-label={`Keep ${file.path}`}
                    onClick={() => decide(file.path, "kept")}
                  >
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
