"use client"

import * as React from "react"
import { CodeEditor } from "@prismshadow/penguin-kit"

const initial = `import { defineConfig } from "@prismshadow/penguin"

export default defineConfig({
  approvals: {
    deploy: "ask",
    run_command: "ask",
    read_file: "allow",
  },
  budget: { weekly: 50 },
})
`

export function CodeEditorDemo() {
  const [value, setValue] = React.useState(initial)
  return (
    <CodeEditor
      value={value}
      onValueChange={setValue}
      language="ts"
      aria-label="penguin.config.ts"
      className="h-72 w-full max-w-2xl"
    />
  )
}
