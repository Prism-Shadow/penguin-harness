import { CodeEditor } from "@prismshadow/penguin-kit"

export function CodeEditorWrap() {
  return (
    <CodeEditor
      defaultValue=""
      placeholder="Write a system prompt for this agent…"
      wrap
      lineNumbers={false}
      aria-label="System prompt"
      className="h-40 w-full max-w-md"
    />
  )
}
