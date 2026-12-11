import { CodeEditor } from "@prismshadow/penguin-kit"

export function CodeEditorWrap() {
  return (
    <CodeEditor
      defaultValue="pnpm install --frozen-lockfile && pnpm --filter @prismshadow/penguin-kit run build && pnpm test -- --reporter=dot"
      placeholder="Commands to run before each session"
      wrap
      lineNumbers={false}
      aria-label="Setup script"
      className="min-h-28 w-full max-w-md"
    />
  )
}
