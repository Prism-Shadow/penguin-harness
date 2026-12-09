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
          <ToolInput input={{ command: "git status --short", cwd: "~/Developer/acme" }} />
          <ToolOutput output={" M app/api/chat/route.ts\n M components/chat.tsx\n?? components/tool.tsx"} />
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
          <ToolTitle>Failed to read <code className="font-mono">app/settings/page.tsx</code></ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ path: "app/settings/page.tsx" }} />
          <ToolOutput errorText="ENOENT: no such file or directory, open 'app/settings/page.tsx'" />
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
