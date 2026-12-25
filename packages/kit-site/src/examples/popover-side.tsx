"use client"

import * as React from "react"

import { Button, Popover, PopoverContent, PopoverTrigger, PopupSide } from "@prismshadow/penguin-kit"

const folders = [
  { name: "Reports", files: ["September", "October"] },
  { name: "Invoices", files: ["Paid", "Unpaid"] },
]

export default function PopoverSide() {
  const [chosen, setChosen] = React.useState(folders[0])
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>Choose a file</PopoverTrigger>
      <PopoverContent className="w-80 flex-row gap-0 overflow-hidden p-0">
        <PopupSide className="flex w-32 flex-col gap-0.5 p-1.5">
          {folders.map((folder) => (
            <Button
              key={folder.name}
              variant="ghost"
              size="sm"
              align="start"
              aria-current={chosen === folder ? "true" : undefined}
              onClick={() => setChosen(folder)}
            >
              {folder.name}
            </Button>
          ))}
        </PopupSide>
        <div className="flex flex-1 flex-col p-1.5">
          {chosen.files.map((file) => (
            <Button key={file} variant="ghost" size="sm" align="start">
              {file}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
