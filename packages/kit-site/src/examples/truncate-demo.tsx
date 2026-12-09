import { Truncate } from "@prismshadow/penguin-kit"

const files = [
  "packages/kit/src/components/confirmation.tsx",
  "packages/kit/src/components/permission-rule.tsx",
  "packages/kit-site/src/content/patterns/agent/tool-approval.md",
]

export function TruncateDemo() {
  return (
    <ul className="flex w-full max-w-56 flex-col gap-1.5 font-mono text-xs">
      {files.map((f) => (
        <li key={f} className="flex min-w-0">
          <Truncate position="middle">{f}</Truncate>
        </li>
      ))}
    </ul>
  )
}
