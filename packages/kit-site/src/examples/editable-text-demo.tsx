"use client"

import * as React from "react"

import { EditableText } from "@prismshadow/penguin-kit"

export default function EditableTextDemo() {
  const [title, setTitle] = React.useState("Refactor the settings forms")
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-heading text-lg font-semibold">
        <EditableText value={title} onValueChange={setTitle} aria-label="Session title" />
      </h3>
      <p className="text-muted-foreground text-sm">Started 12 minutes ago</p>
    </div>
  )
}
