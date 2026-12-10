"use client"

import * as React from "react"
import {
  Badge,
  Button,
  CodeEditor,
  CodeBlockTitle,
} from "@prismshadow/penguin-kit"

const saved = `{
  "name": "penguin-harness",
  "private": true,
  "packageManager": "pnpm@10.18.0"
}
`

export function CodeEditorSave() {
  const [value, setValue] = React.useState(saved)
  const [base, setBase] = React.useState(saved)
  const dirty = value !== base

  return (
    <div className="flex w-full max-w-xl flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <CodeBlockTitle>package.json</CodeBlockTitle>
        {dirty && <Badge variant="secondary">Edited</Badge>}
        <div className="ms-auto flex gap-2">
          <Button variant="outline" size="sm" disabled={!dirty} onClick={() => setValue(base)}>
            Revert
          </Button>
          <Button size="sm" disabled={!dirty} onClick={() => setBase(value)}>
            Save
          </Button>
        </div>
      </div>
      <CodeEditor
        value={value}
        onValueChange={setValue}
        onSave={setBase}
        language="json"
        aria-label="package.json"
        className="h-48"
      />
    </div>
  )
}
