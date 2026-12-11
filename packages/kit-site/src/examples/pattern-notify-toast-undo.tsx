"use client"

import * as React from "react"

import { Button, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle, toast } from "@prismshadow/penguin-kit"

const initial = [
  { id: "releaseNotes", title: "Draft release notes for 0.3", meta: "Done · 10:16" },
  { id: "auditImporter", title: "Audit theme-pack importer", meta: "Done · 08:16" },
]

export function PatternNotifyToastUndo() {
  const [sessions, setSessions] = React.useState(initial)
  const listRef = React.useRef<HTMLDivElement>(null)

  function archive(id: string) {
    const index = sessions.findIndex((s) => s.id === id)
    const session = sessions[index]
    setSessions((list) => list.filter((s) => s.id !== id))
    // The row and its button go away: keep the keyboard's place on the next row, or the list.
    requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("button")
      const next = buttons?.[Math.min(index, (buttons?.length ?? 1) - 1)]
      ;(next ?? listRef.current)?.focus()
    })
    const toastId = toast(`Archived “${session.title}”`, {
      duration: 10000,
      action: {
        label: "Undo",
        onClick: () => {
          setSessions((list) => {
            const next = list.filter((s) => s.id !== id)
            next.splice(index, 0, session)
            return next
          })
          toast.close(toastId)
        },
      },
    })
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <ItemGroup ref={listRef} tabIndex={-1} aria-label="Sessions" className="rounded-xl border outline-none">
        {sessions.map((s) => (
          <Item key={s.id} size="sm">
            <ItemContent>
              <ItemTitle>{s.title}</ItemTitle>
              <ItemDescription>{s.meta}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button variant="outline" size="sm" onClick={() => archive(s.id)}>
                Archive
              </Button>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
      {sessions.length === 0 ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setSessions(initial)}>
          Reset the example
        </Button>
      ) : null}
    </div>
  )
}
