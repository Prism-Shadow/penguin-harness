import { CodeEditor } from "@prismshadow/penguin-kit"

const source = `def handler(event):
    """Called once per tool call."""
    if event.tool == "deploy":
        return "ask"
    return "allow"
`

export function CodeEditorReadOnly() {
  return (
    <CodeEditor
      defaultValue={source}
      language="python"
      readOnly
      aria-label="policy.py"
      className="w-full max-w-md"
    />
  )
}
