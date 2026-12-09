import {
  Tool,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolInput,
  ToolOutput,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

export function ToolDemo() {
  return (
    <Trace className="max-w-md">
      <Tool state="output-available" defaultOpen>
        <ToolHeader>
          <ToolTitle>Ran <code className="font-mono">git status --short</code></ToolTitle>
          <ToolDescription>0.4s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "git status --short", cwd: "~/Developer/penguin-harness" }} />
          <ToolOutput output={" M packages/web/src/settings/general.tsx\n M packages/web/src/settings/notifications.tsx\n?? packages/web/src/settings/field-row.tsx"} />
        </ToolContent>
      </Tool>
      <Tool state="input-available">
        <ToolHeader>
          <ToolTitle>Running <code className="font-mono">pnpm test</code></ToolTitle>
          <ToolDescription>12s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "pnpm test" }} />
        </ToolContent>
      </Tool>
      <Tool state="output-error">
        <ToolHeader>
          <ToolTitle>Failed to read <code className="font-mono">packages/web/src/settings/index.tsx</code></ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ path: "packages/web/src/settings/index.tsx" }} />
          <ToolOutput errorText="ENOENT: no such file or directory, open 'packages/web/src/settings/index.tsx'" />
        </ToolContent>
      </Tool>
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle>Denied <code className="font-mono">rm -rf node_modules</code></ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "rm -rf node_modules" }} />
        </ToolContent>
      </Tool>
    </Trace>
  )
}
