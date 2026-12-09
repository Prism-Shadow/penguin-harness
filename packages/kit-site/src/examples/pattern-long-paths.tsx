import { ClampedText, ClampedTextContent, ClampedTextTrigger, Truncate } from "@prismshadow/penguin-kit"

const files = [
  { path: "packages/kit/src/components/confirmation.tsx", added: 12 },
  { path: "packages/kit/src/components/permission-rule.tsx", added: 4 },
  { path: "packages/kit-site/src/content/patterns/agent/tool-approval.md", added: 31 },
]

export function PatternLongPaths() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-3 rounded-xl border p-3 text-sm">
      <Truncate className="font-medium">Refactor the auth module and move the token refresh into a hook</Truncate>
      <ClampedText lines={2}>
        <ClampedTextContent render={<p />} className="text-muted-foreground">
          Moves the refresh logic out of the fetch wrapper into useSession, so every caller shares one refresh. The old
          wrapper stays for a release, logs a warning when used, and is removed in 0.9.
        </ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
      <ul className="flex flex-col gap-1">
        {files.map((f) => (
          <li key={f.path} className="flex min-w-0 items-center gap-2 font-mono text-xs">
            <Truncate position="middle">{f.path}</Truncate>
            <span className="text-success ml-auto shrink-0">+{f.added}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
