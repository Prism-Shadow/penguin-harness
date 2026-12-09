"use client"

import * as React from "react"
import { ArchiveIcon, PlusIcon } from "lucide-react"

import { Button, MotionItem, MotionList } from "@prismshadow/penguin-kit"

const titles = [
  "Fix the flaky upload test",
  "Migrate the docs site",
  "Nightly dependency audit",
  "Release checklist for 0.3",
  "Review the billing export",
  "Rename the session store",
]

export function MotionListDemo() {
  const next = React.useRef(4)
  const [rows, setRows] = React.useState(() => titles.slice(0, 4).map((title, id) => ({ id, title })))
  const add = () => {
    const id = next.current++
    setRows((r) => [{ id, title: titles[id % titles.length] }, ...r])
  }
  // The last row moves to the top, as a session with a new reply would.
  const bump = () => setRows((r) => (r.length > 1 ? [r[r.length - 1], ...r.slice(0, -1)] : r))
  const archive = (id: number) => setRows((r) => r.filter((row) => row.id !== id))
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={add} data-motion-action="add">
          <PlusIcon />
          New session
        </Button>
        <Button variant="outline" size="sm" onClick={bump} data-motion-action="bump">
          Move the last to top
        </Button>
      </div>
      <ul className="relative flex flex-col rounded-lg border p-1" data-motion-target>
        <MotionList>
          {rows.map((row) => (
            <MotionItem
              key={row.id}
              render={<li />}
              className="hover:bg-accent flex h-9 items-center justify-between gap-2 rounded-md ps-2.5 pe-1 text-sm"
            >
              <span className="truncate">{row.title}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Archive ${row.title}`}
                onClick={() => archive(row.id)}
                data-motion-action="archive"
              >
                <ArchiveIcon />
              </Button>
            </MotionItem>
          ))}
        </MotionList>
      </ul>
    </div>
  )
}
