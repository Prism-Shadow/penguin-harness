import { Markdown } from "@prismshadow/penguin-kit"

const source = `### Summary

The build passed on all three machines. Two warnings came from \`eslint\`:

- an unused import in \`session-list.tsx\`
- a missing dependency in \`useEffect\``

export function MarkdownSize() {
  return (
    <div className="grid w-full max-w-2xl gap-8 sm:grid-cols-2">
      <Markdown>{source}</Markdown>
      <Markdown size="sm">{source}</Markdown>
    </div>
  )
}
